/**
 * hidden-gateways.integration.test.ts
 *
 * Decisión del dueño: los alumnos pagan SOLO con Flow, Fintoc Pay y transferencia.
 * Stripe, Mercado Pago, Khipu, PayU, Kushki, OpenPay y MACH están OCULTOS (fail-closed):
 * sus rutas responden 404 y no activan membresías aunque el gym las tenga configuradas.
 * Este archivo NO mockea la lista permitida (los tests de cada pasarela sí, para cubrir su código dormido).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import Stripe from 'stripe'
import Fastify, { FastifyInstance } from 'fastify'
import jwt from '@fastify/jwt'
import { paymentRoutes } from '../payments.routes'
import { handleMachWebhook, handleKushkiCallback, getEnabledGateways } from '../payments.service'
import { STUDENT_GATEWAYS } from '../student-gateways'
import { prisma } from '../../../lib/prisma'

const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_dev_key_cambiar_en_produccion'
const SLUG = 'qa-hidden-gw'

let app: FastifyInstance
let gymId: string, userId: string, planId: string, token: string, adminToken: string

const fakeJwt = (merchantId: string) =>
  ['h', Buffer.from(JSON.stringify({ merchantId })).toString('base64url'), 'sig-invalida'].join('.')

async function wipe() {
  const g = await prisma.gym.findUnique({ where: { slug: SLUG } })
  if (!g) return
  await prisma.paymentCheckout.deleteMany({ where: { gymId: g.id } })
  const users = await prisma.user.findMany({ where: { gymId: g.id }, select: { id: true } })
  await prisma.membership.deleteMany({ where: { userId: { in: users.map(u => u.id) } } })
  await prisma.user.deleteMany({ where: { gymId: g.id } })
  await prisma.plan.deleteMany({ where: { gymId: g.id } })
  await prisma.gym.delete({ where: { id: g.id } })
}

beforeAll(async () => {
  await wipe()
  const gym = await prisma.gym.create({
    data: {
      name: 'QA Hidden Gateways', slug: SLUG, status: 'ACTIVE',
      paymentGateways: {
        stripe: { enabled: true }, mercadopago: { enabled: true, accessToken: 'x' },
        khipu: { enabled: true, receiverId: '1', secret: 's' }, payu: { enabled: true },
        kushki: { enabled: true, privateMerchantId: 'merchant-1' }, openpay: { enabled: true },
        mach: { enabled: true, apiKey: 'k' },
        flow: { enabled: true, apiKey: 'a', secretKey: 's', sandbox: true },
        fintocPayments: { enabled: true, secretKey: 'sk', webhookSecret: 'wh' },
      },
    },
  })
  gymId = gym.id
  const user = await prisma.user.create({ data: { gymId, name: 'Alumno', email: 'qa-hidden-gw@test.local', passwordHash: 'x', role: 'MEMBER' } })
  userId = user.id
  const admin = await prisma.user.create({ data: { gymId, name: 'Admin', email: 'qa-hidden-gw-admin@test.local', passwordHash: 'x', role: 'ADMIN' } })
  planId = (await prisma.plan.create({ data: { gymId, name: 'Plan', priceCents: 30000, currency: 'CLP', durationDays: 30, isActive: true } })).id

  app = Fastify({ logger: false })
  await app.register(jwt, { secret: JWT_SECRET })
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (req: any, body: Buffer, done: any) => {
    req.rawBody = body
    try { done(null, body.length ? JSON.parse(body.toString()) : null) } catch { done(null, null) }
  })
  await app.register(paymentRoutes, { prefix: '/api' })
  await app.ready()
  token = app.jwt.sign({ userId, gymId, email: 'qa-hidden-gw@test.local', role: 'MEMBER', name: 'Alumno' })
  adminToken = app.jwt.sign({ userId: admin.id, gymId, email: 'qa-hidden-gw-admin@test.local', role: 'ADMIN', name: 'Admin' })
})

afterAll(async () => {
  await app.close()
  await wipe()
  await prisma.$disconnect()
})

describe('lista permitida central', () => {
  it('solo flow y fintocPayments', () => {
    expect([...STUDENT_GATEWAYS].sort()).toEqual(['fintocPayments', 'flow'])
  })

  it('GET /payments/gateways devuelve solo las permitidas aunque el gym tenga todas habilitadas', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/payments/gateways', headers: { authorization: `Bearer ${token}` } })
    expect(res.statusCode).toBe(200)
    expect(res.json().gateways.sort()).toEqual(['fintocPayments', 'flow'])
    expect((await getEnabledGateways(gymId)).sort()).toEqual(['fintocPayments', 'flow'])
  })
})

describe('checkout de pasarelas ocultas → 404', () => {
  const checkoutPaths = [
    '/api/payments/checkout/mercadopago', '/api/payments/checkout/khipu', '/api/payments/checkout/payu',
    '/api/payments/checkout/kushki', '/api/payments/checkout/openpay', '/api/payments/checkout/mach',
    '/api/payments/checkout-self',
  ]
  for (const url of checkoutPaths) {
    it(`POST ${url}`, async () => {
      const res = await app.inject({ method: 'POST', url, headers: { authorization: `Bearer ${token}` }, payload: { planId } })
      expect(res.statusCode).toBe(404)
      expect(res.json()).toEqual({ error: 'No encontrado' })
    })
    it(`POST ${url} sin token también 404 (no revela la ruta)`, async () => {
      const res = await app.inject({ method: 'POST', url, payload: { planId } })
      expect(res.statusCode).toBe(404)
    })
  }

  it('POST /payments/checkout (Stripe del admin) → 404', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/payments/checkout', headers: { authorization: `Bearer ${adminToken}` }, payload: { planId, userId } })
    expect(res.statusCode).toBe(404)
  })
})

describe('callbacks/webhooks de pasarelas ocultas → 404 y no activan nada', () => {
  const noMemberships = async () => expect(await prisma.membership.count({ where: { userId } })).toBe(0)

  it('MACH: webhook sin autenticación con external_id armado por prefijos (antes explotable)', async () => {
    const external_id = `${gymId.slice(0, 8)}-${planId.slice(0, 8)}-${userId.slice(0, 8)}-123`
    const res = await app.inject({
      method: 'POST', url: '/api/payments/webhook/mach',
      payload: { status: 'PAID', external_id, payment_id: 'pay_forged_1', amount: 30000 },
    })
    expect(res.statusCode).toBe(404)
    await noMemberships()
  })

  it('MACH: aun llamando al servicio directo no activa la membresía', async () => {
    const external_id = `${gymId.slice(0, 8)}-${planId.slice(0, 8)}-${userId.slice(0, 8)}-123`
    const out = await handleMachWebhook({ status: 'PAID', external_id, payment_id: 'pay_forged_2' }, undefined)
    expect(out).toEqual({ received: true })
    await noMemberships()
  })

  it('Kushki: callback con JWT sin firma verificada (antes explotable)', async () => {
    await prisma.paymentCheckout.create({ data: { gateway: 'kushki', externalRef: 'ticket-forged', gymId, userId, planId, amountCents: 30000, currency: 'CLP' } })
    const res = await app.inject({
      method: 'POST', url: '/api/payments/callback/kushki',
      headers: { 'x-kushki-token': fakeJwt('merchant-1') },
      payload: { ticketNumber: 'ticket-forged', transactionStatus: 'APPROVAL' },
    })
    expect(res.statusCode).toBe(404)
    await noMemberships()
    await expect(handleKushkiCallback({ ticketNumber: 'ticket-forged', transactionStatus: 'APPROVAL' }, fakeJwt('merchant-1')))
      .rejects.toThrow(/no disponible/i)
    await noMemberships()
  })

  const others: Array<[string, string]> = [
    ['POST', '/api/payments/webhook/mercadopago'], ['POST', '/api/payments/callback/khipu'],
    ['POST', '/api/payments/callback/payu'], ['GET', '/api/payments/callback/openpay?orderId=x'],
  ]
  for (const [method, url] of others) {
    it(`${method} ${url}`, async () => {
      const res = await app.inject({ method: method as 'POST' | 'GET', url, payload: method === 'POST' ? {} : undefined })
      expect(res.statusCode).toBe(404)
      await noMemberships()
    })
  }
})

describe('Stripe: el webhook sigue vivo para la suscripción de plataforma pero no activa membresías de alumnos', () => {
  it('checkout.session.completed de alumno firmado correctamente → 200 y sin membresía', async () => {
    const secret = 'whsec_test_hidden_gateways_secret'
    const prev = process.env.STRIPE_WEBHOOK_SECRET
    process.env.STRIPE_WEBHOOK_SECRET = secret
    try {
      const stripe = new Stripe('sk_test_dummy', { apiVersion: '2026-02-25.clover' })
      const event = {
        id: 'evt_hidden_1', object: 'event', type: 'checkout.session.completed', livemode: false,
        created: Math.floor(Date.now() / 1000), pending_webhooks: 1, request: { id: null, idempotency_key: null },
        data: { object: { id: 'cs_test_1', metadata: { gymId, planId, userId } } },
      }
      const payload = JSON.stringify(event)
      const header = stripe.webhooks.generateTestHeaderString({ payload, secret })
      const res = await app.inject({
        method: 'POST', url: '/api/payments/webhook/stripe',
        headers: { 'content-type': 'application/json', 'stripe-signature': header }, payload,
      })
      expect(res.statusCode).toBe(200)
      expect(await prisma.membership.count({ where: { userId } })).toBe(0)
    } finally {
      process.env.STRIPE_WEBHOOK_SECRET = prev
    }
  })
})

describe('Flow sigue disponible', () => {
  it('POST /payments/checkout/flow no está oculto (llega a Flow; error de pasarela genérico, no 404)', async () => {
    const spy = vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: false, status: 502, headers: new Headers(), text: async () => '<html>secret internal body</html>',
    } as unknown as Response)
    const res = await app.inject({ method: 'POST', url: '/api/payments/checkout/flow', headers: { authorization: `Bearer ${token}` }, payload: { planId } })
    spy.mockRestore()
    expect(res.statusCode).toBe(400)
    expect(res.body).not.toMatch(/secret internal body/)
  })
})
