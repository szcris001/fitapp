/**
 * fintoc-pay.security.integration.test.ts
 *
 * Aislamiento multi-tenant y fail-closed del webhook de Fintoc Pay:
 *  - un gym (con su propio webhookSecret válido) no puede activar la intención de otro gym
 *  - monto/moneda del evento deben coincidir con la intención
 *  - un `failed` tardío no degrada una intención ya SUCCEEDED
 *  - el estado de una intención solo lo ve su dueño dentro de su gym
 */
import crypto from 'crypto'
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import Fastify, { FastifyInstance } from 'fastify'
import jwt from '@fastify/jwt'
import { paymentRoutes } from '../payments.routes'
import { prisma } from '../../../lib/prisma'

vi.mock('../../../lib/email', () => ({
  sendPaymentConfirmation: vi.fn().mockResolvedValue(undefined),
  sendPaymentRejection: vi.fn().mockResolvedValue(undefined),
}))

const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_dev_key_cambiar_en_produccion'
const SLUG_A = 'qa-fintocpay-sec-a'
const SLUG_B = 'qa-fintocpay-sec-b'
const SECRET_A = 'whsec_sec_gym_a'
const SECRET_B = 'whsec_sec_gym_b'

let app: FastifyInstance
let gymAId: string, gymBId: string
let memberAId: string, memberBId: string
let planAId: string
let tokenA: string, tokenB: string

const sign = (body: object, secret: string) =>
  crypto.createHmac('sha256', secret).update(JSON.stringify(body)).digest('hex')

function webhookBody(type: string, intentId: string, gymId: string, extra: Record<string, unknown> = {}) {
  return {
    type,
    data: { id: intentId, amount: 30000, currency: 'CLP', metadata: { gymId }, ...extra },
  }
}

async function postWebhook(body: object, secret: string) {
  return app.inject({
    method: 'POST',
    url: '/api/payments/webhook/fintoc-pay',
    headers: { 'content-type': 'application/json', 'fintoc-signature': sign(body, secret) },
    payload: JSON.stringify(body),
  })
}

async function makeIntent(id: string, overrides: Record<string, unknown> = {}) {
  return prisma.fintocPaymentIntent.create({
    data: {
      gymId: gymAId, userId: memberAId, planId: planAId, fintocIntentId: id,
      widgetUrl: 'https://widget.fintoc.com/x', status: 'PENDING', amountCents: 30000,
      ...overrides,
    } as any,
  })
}

async function wipe() {
  for (const slug of [SLUG_A, SLUG_B]) {
    const g = await prisma.gym.findUnique({ where: { slug } })
    if (!g) continue
    await prisma.fintocPaymentIntent.deleteMany({ where: { gymId: g.id } })
    const users = await prisma.user.findMany({ where: { gymId: g.id }, select: { id: true } })
    await prisma.membership.deleteMany({ where: { userId: { in: users.map(u => u.id) } } })
    await prisma.user.deleteMany({ where: { gymId: g.id } })
    await prisma.plan.deleteMany({ where: { gymId: g.id } })
    await prisma.gym.delete({ where: { id: g.id } })
  }
}

beforeAll(async () => {
  await wipe()
  const gA = await prisma.gym.create({ data: { name: 'QA FPay Sec A', slug: SLUG_A, status: 'ACTIVE',
    paymentGateways: { fintocPayments: { enabled: true, secretKey: 'sk_a', webhookSecret: SECRET_A, currency: 'CLP' } } } })
  const gB = await prisma.gym.create({ data: { name: 'QA FPay Sec B', slug: SLUG_B, status: 'ACTIVE',
    paymentGateways: { fintocPayments: { enabled: true, secretKey: 'sk_b', webhookSecret: SECRET_B, currency: 'CLP' } } } })
  gymAId = gA.id; gymBId = gB.id
  const mA = await prisma.user.create({ data: { gymId: gymAId, name: 'M A', email: 'qa-fpsec-a@test.local', passwordHash: 'x', role: 'MEMBER' } })
  const mB = await prisma.user.create({ data: { gymId: gymBId, name: 'M B', email: 'qa-fpsec-b@test.local', passwordHash: 'x', role: 'MEMBER' } })
  memberAId = mA.id; memberBId = mB.id
  planAId = (await prisma.plan.create({ data: { gymId: gymAId, name: 'Plan A', priceCents: 30000, currency: 'CLP', durationDays: 30, isActive: true } })).id

  app = Fastify({ logger: false })
  await app.register(jwt, { secret: JWT_SECRET })
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (req: any, body: Buffer, done: any) => {
    req.rawBody = body
    try { done(null, body.length ? JSON.parse(body.toString()) : null) } catch { done(null, null) }
  })
  await app.register(paymentRoutes, { prefix: '/api' })
  await app.ready()
  tokenA = app.jwt.sign({ userId: memberAId, gymId: gymAId, email: 'qa-fpsec-a@test.local', role: 'MEMBER', name: 'M A' })
  tokenB = app.jwt.sign({ userId: memberBId, gymId: gymBId, email: 'qa-fpsec-b@test.local', role: 'MEMBER', name: 'M B' })
})

afterAll(async () => {
  await app.close()
  await wipe()
  await prisma.$disconnect()
})

describe('Fintoc Pay webhook — aislamiento entre gimnasios', () => {
  it('gym B firma (con SU secret válido) un evento succeeded para una intención del gym A → no activa nada', async () => {
    const id = `fi_sec_cross_${Date.now()}`
    await makeIntent(id)
    const res = await postWebhook(webhookBody('payment_intent.succeeded', id, gymBId), SECRET_B)
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ received: true })

    const intent = await prisma.fintocPaymentIntent.findUnique({ where: { fintocIntentId: id } })
    expect(intent!.status).toBe('PENDING')
    expect(intent!.membershipId).toBeNull()
    expect(await prisma.membership.count({ where: { userId: memberAId } })).toBe(0)
  })

  it('gym B tampoco puede marcar como FAILED una intención del gym A', async () => {
    const id = `fi_sec_crossfail_${Date.now()}`
    await makeIntent(id)
    const res = await postWebhook(webhookBody('payment_intent.failed', id, gymBId), SECRET_B)
    expect(res.statusCode).toBe(200)
    expect((await prisma.fintocPaymentIntent.findUnique({ where: { fintocIntentId: id } }))!.status).toBe('PENDING')
  })

  it('metadata.gymId = A pero firmado con el secret de B → 401', async () => {
    const id = `fi_sec_badsecret_${Date.now()}`
    await makeIntent(id)
    const res = await postWebhook(webhookBody('payment_intent.succeeded', id, gymAId), SECRET_B)
    expect(res.statusCode).toBe(401)
    expect((await prisma.fintocPaymentIntent.findUnique({ where: { fintocIntentId: id } }))!.status).toBe('PENDING')
  })

  it('gym inexistente y gymId no-string responden sin filtrar existencia (401/400), nunca 500', async () => {
    const body = webhookBody('payment_intent.succeeded', 'fi_x', '00000000-0000-0000-0000-000000000000')
    expect((await postWebhook(body, SECRET_A)).statusCode).toBe(401)
    const weird = { type: 'payment_intent.succeeded', data: { id: 'fi_x', metadata: { gymId: { $ne: 1 } } } }
    expect((await postWebhook(weird, SECRET_A)).statusCode).toBe(400)
  })

  it('gym A con su propio secret activa SU intención (caso feliz) y el segundo envío es idempotente', async () => {
    const id = `fi_sec_ok_${Date.now()}`
    await makeIntent(id)
    const body = webhookBody('payment_intent.succeeded', id, gymAId)
    expect((await postWebhook(body, SECRET_A)).statusCode).toBe(200)
    expect((await postWebhook(body, SECRET_A)).statusCode).toBe(200)
    const intent = await prisma.fintocPaymentIntent.findUnique({ where: { fintocIntentId: id } })
    expect(intent!.status).toBe('SUCCEEDED')
    expect(intent!.membershipId).not.toBeNull()
    expect(await prisma.membership.count({ where: { paymentNotes: `fintoc_pay:${id}` } })).toBe(1)
  })

  it('dos webhooks simultáneos → una sola membresía', async () => {
    const id = `fi_sec_race_${Date.now()}`
    await makeIntent(id)
    const body = webhookBody('payment_intent.succeeded', id, gymAId)
    await Promise.all([postWebhook(body, SECRET_A), postWebhook(body, SECRET_A), postWebhook(body, SECRET_A)])
    expect(await prisma.membership.count({ where: { paymentNotes: `fintoc_pay:${id}` } })).toBe(1)
  })
})

describe('Fintoc Pay webhook — monto y estado', () => {
  it('monto del evento distinto al de la intención → no activa', async () => {
    const id = `fi_sec_amount_${Date.now()}`
    await makeIntent(id)
    const res = await postWebhook(webhookBody('payment_intent.succeeded', id, gymAId, { amount: 100 }), SECRET_A)
    expect(res.statusCode).toBe(200)
    expect((await prisma.fintocPaymentIntent.findUnique({ where: { fintocIntentId: id } }))!.status).toBe('PENDING')
  })

  it('evento sin monto → no activa (fail-closed)', async () => {
    const id = `fi_sec_noamount_${Date.now()}`
    await makeIntent(id)
    const body = { type: 'payment_intent.succeeded', data: { id, metadata: { gymId: gymAId } } }
    expect((await postWebhook(body, SECRET_A)).statusCode).toBe(200)
    expect((await prisma.fintocPaymentIntent.findUnique({ where: { fintocIntentId: id } }))!.status).toBe('PENDING')
  })

  it('moneda distinta a la del plan → no activa', async () => {
    const id = `fi_sec_cur_${Date.now()}`
    await makeIntent(id)
    await postWebhook(webhookBody('payment_intent.succeeded', id, gymAId, { currency: 'MXN' }), SECRET_A)
    expect((await prisma.fintocPaymentIntent.findUnique({ where: { fintocIntentId: id } }))!.status).toBe('PENDING')
  })

  it('un payment_intent.failed tardío no degrada una intención SUCCEEDED', async () => {
    const id = `fi_sec_nodowngrade_${Date.now()}`
    await makeIntent(id)
    await postWebhook(webhookBody('payment_intent.succeeded', id, gymAId), SECRET_A)
    await postWebhook(webhookBody('payment_intent.failed', id, gymAId), SECRET_A)
    expect((await prisma.fintocPaymentIntent.findUnique({ where: { fintocIntentId: id } }))!.status).toBe('SUCCEEDED')
  })
})

describe('Fintoc Pay — estado de la intención', () => {
  it('solo el dueño, dentro de su gym, ve el estado; otro alumno/gym recibe 404', async () => {
    const id = `fi_sec_status_${Date.now()}`
    await makeIntent(id)
    const url = `/api/payments/fintoc-pay/status/${id}`
    expect((await app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${tokenA}` } })).statusCode).toBe(200)
    expect((await app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${tokenB}` } })).statusCode).toBe(404)
  })
})

describe('Fintoc Pay — checkout', () => {
  it('moneda del plan distinta a la de la pasarela → rechazado sin llamar a Fintoc', async () => {
    const plan = await prisma.plan.create({ data: { gymId: gymAId, name: 'Plan USD', priceCents: 1000, currency: 'USD', durationDays: 30, isActive: true } })
    const spy = vi.spyOn(global, 'fetch')
    const res = await app.inject({
      method: 'POST', url: '/api/payments/checkout/fintoc-pay',
      headers: { authorization: `Bearer ${tokenA}` }, payload: { planId: plan.id },
    })
    expect(res.statusCode).toBe(400)
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })

  it('el fetch a Fintoc lleva timeout (AbortSignal)', async () => {
    const spy = vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: true, json: async () => ({ id: `fi_sec_to_${Date.now()}`, widget_url: 'https://widget.fintoc.com/t' }),
    } as Response)
    const res = await app.inject({
      method: 'POST', url: '/api/payments/checkout/fintoc-pay',
      headers: { authorization: `Bearer ${tokenA}` }, payload: { planId: planAId },
    })
    expect(res.statusCode).toBe(200)
    const init = spy.mock.calls[0][1] as RequestInit
    expect(init.signal).toBeInstanceOf(AbortSignal)
    spy.mockRestore()
  })
})
