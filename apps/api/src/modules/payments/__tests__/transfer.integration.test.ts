/**
 * transfer.integration.test.ts
 *
 * Tests de integración para el flujo de comprobante de transferencia bancaria.
 *
 * Flujo completo:
 *   1. Alumno sube comprobante (multipart) → membresía INACTIVE con transferStatus PENDING_REVIEW
 *   2. Admin ve lista de transferencias pendientes
 *   3. Admin confirma → membresía pasa a ACTIVE con paidAt registrado
 *      ó Admin rechaza → membresía queda INACTIVE con transferStatus REJECTED
 *
 * Estrategia de testing del endpoint multipart:
 *   El endpoint POST /payments/transfer/receipt usa @fastify/multipart y llama a
 *   request.file(). Testear multipart via fastify.inject() requiere construir el
 *   boundary a mano. Para los casos que no necesitan validar el archivo en sí
 *   (ej: auth y validaciones de parámetros), se usa multipart mínimo.
 *   Para el flujo feliz, se llama a submitTransferReceipt() directamente sobre la
 *   DB — esto valida la lógica de negocio sin depender de la capa de file upload.
 *
 * Setup:
 *   - Gym A (gymSlug: qa-transfer-gym-a) con admin y member
 *   - Gym B (gymSlug: qa-transfer-gym-b) con admin (para tests cross-gym)
 *   - Plan activo en Gym A
 *
 * Cleanup:
 *   - Borra membresías creadas durante los tests por ID
 *   - Borra usuarios y gyms en orden correcto por FK
 */

import fs from 'fs'
import path from 'path'
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import Fastify, { FastifyInstance } from 'fastify'
import jwt from '@fastify/jwt'
import multipart from '@fastify/multipart'
import bcrypt from 'bcryptjs'
import { paymentRoutes } from '../payments.routes'
import { submitTransferReceipt, confirmTransfer, rejectTransfer } from '../payments.service'
import { prisma } from '../../../lib/prisma'

// Mockeamos el envío de emails para poder contar llamadas (tests de concurrencia e
// idempotencia de Bug 1/Bug 2) sin depender de Ethereal real.
vi.mock('../../../lib/email', () => ({
  sendPaymentConfirmation: vi.fn().mockResolvedValue(undefined),
  sendPaymentRejection: vi.fn().mockResolvedValue(undefined),
}))
import { sendPaymentConfirmation, sendPaymentRejection } from '../../../lib/email'

// ─── Constantes de fixtures ───────────────────────────────────────────────────

const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_dev_key_cambiar_en_produccion'
const TEST_PASSWORD = 'password123'

const GYM_A_SLUG = 'qa-transfer-gym-a'
const GYM_B_SLUG = 'qa-transfer-gym-b'

// IDs creados en setup — para cleanup limpio en afterAll
let gymAId: string
let gymBId: string
let adminAId: string
let memberAId: string
let adminBId: string
let planId: string

// Tokens JWT
let adminAToken: string
let memberAToken: string
let adminBToken: string

// IDs de membresías creadas en tests — para cleanup
const createdMembershipIds: string[] = []

// ─── Helper: construir la app Fastify mínima ──────────────────────────────────

async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: false })

  await app.register(jwt, { secret: JWT_SECRET })
  await app.register(multipart, { limits: { fileSize: 5 * 1024 * 1024 } })

  // addContentTypeParser para rawBody (necesario para que JSON no rompa el parser)
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'buffer' },
    function (_req: any, body: Buffer, done: (err: Error | null, body?: unknown) => void) {
      _req.rawBody = body
      if (!body || body.length === 0) { done(null, null); return }
      try { done(null, JSON.parse(body.toString())) }
      catch { done(null, null) }
    },
  )

  await app.register(paymentRoutes, { prefix: '/api' })
  await app.ready()
  return app
}

// ─── Helper: firmar un token JWT directamente (sin login HTTP) ───────────────

function signToken(app: FastifyInstance, payload: object): string {
  return app.jwt.sign(payload)
}

// ─── Helper: construir un body multipart mínimo con un "archivo" ─────────────

// Bytes mínimos con firma real de JPEG (el servidor valida el tipo por contenido)
const JPEG_BYTES = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('fake-jpeg-body')])
const RECEIPTS_DIR = path.join(process.cwd(), 'uploads', 'receipts')
const receiptFilesOf = (userId: string) =>
  fs.existsSync(RECEIPTS_DIR) ? fs.readdirSync(RECEIPTS_DIR).filter(f => f.startsWith(userId)) : []

function buildMultipartBody(boundary: string, filename: string, fileContent: Buffer, contentType = 'image/jpeg'): Buffer {
  const header = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`
  const footer = `\r\n--${boundary}--\r\n`
  return Buffer.concat([
    Buffer.from(header),
    fileContent,
    Buffer.from(footer),
  ])
}

// ─── Setup / Teardown global ──────────────────────────────────────────────────

beforeAll(async () => {
  const passwordHash = await bcrypt.hash(TEST_PASSWORD, 10)

  // Limpiar residuos de runs anteriores
  for (const slug of [GYM_A_SLUG, GYM_B_SLUG]) {
    const existingGym = await prisma.gym.findUnique({ where: { slug } })
    if (existingGym) {
      // Borrar membresías y luego usuarios del gym
      const users = await prisma.user.findMany({ where: { gymId: existingGym.id }, select: { id: true } })
      if (users.length) {
        await prisma.membership.deleteMany({ where: { userId: { in: users.map(u => u.id) } } })
        await prisma.user.deleteMany({ where: { gymId: existingGym.id } })
      }
      await prisma.plan.deleteMany({ where: { gymId: existingGym.id } })
      await prisma.gym.delete({ where: { id: existingGym.id } })
    }
  }

  // Crear Gym A
  const gymA = await prisma.gym.create({
    data: { name: 'QA Transfer Gym A', slug: GYM_A_SLUG, status: 'ACTIVE' },
  })
  gymAId = gymA.id

  // Crear Gym B
  const gymB = await prisma.gym.create({
    data: { name: 'QA Transfer Gym B', slug: GYM_B_SLUG, status: 'ACTIVE' },
  })
  gymBId = gymB.id

  // Crear usuarios en Gym A
  const adminA = await prisma.user.create({
    data: { gymId: gymAId, name: 'Admin Transfer A', email: 'qa-transfer-admin-a@test.local', passwordHash, role: 'ADMIN' },
  })
  adminAId = adminA.id

  const memberA = await prisma.user.create({
    data: { gymId: gymAId, name: 'Member Transfer A', email: 'qa-transfer-member-a@test.local', passwordHash, role: 'MEMBER' },
  })
  memberAId = memberA.id

  // Crear admin en Gym B
  const adminB = await prisma.user.create({
    data: { gymId: gymBId, name: 'Admin Transfer B', email: 'qa-transfer-admin-b@test.local', passwordHash, role: 'ADMIN' },
  })
  adminBId = adminB.id

  // Crear plan activo en Gym A
  const plan = await prisma.plan.create({
    data: {
      gymId: gymAId,
      name: 'Plan Test Transferencia',
      priceCents: 30000,
      currency: 'CLP',
      durationDays: 30,
      isActive: true,
    },
  })
  planId = plan.id

  // Generar tokens usando una app temporal solo para sign
  const tempApp = Fastify({ logger: false })
  await tempApp.register(jwt, { secret: JWT_SECRET })
  await tempApp.ready()

  adminAToken = tempApp.jwt.sign({ userId: adminAId, gymId: gymAId, email: 'qa-transfer-admin-a@test.local', role: 'ADMIN', name: 'Admin Transfer A' })
  memberAToken = tempApp.jwt.sign({ userId: memberAId, gymId: gymAId, email: 'qa-transfer-member-a@test.local', role: 'MEMBER', name: 'Member Transfer A' })
  adminBToken = tempApp.jwt.sign({ userId: adminBId, gymId: gymBId, email: 'qa-transfer-admin-b@test.local', role: 'ADMIN', name: 'Admin Transfer B' })

  await tempApp.close()
})

afterAll(async () => {
  // Limpiar membresías creadas en los tests
  if (createdMembershipIds.length) {
    await prisma.membership.deleteMany({ where: { id: { in: createdMembershipIds } } })
  }
  // Limpiar en orden FK
  await prisma.membership.deleteMany({ where: { userId: { in: [adminAId, memberAId, adminBId].filter(Boolean) } } })
  await prisma.user.deleteMany({ where: { id: { in: [adminAId, memberAId, adminBId].filter(Boolean) } } })
  await prisma.plan.deleteMany({ where: { id: planId } })
  await prisma.gym.deleteMany({ where: { id: { in: [gymAId, gymBId].filter(Boolean) } } })
  await prisma.$disconnect()
})

// ─── Helper: aislar cada fixture del lock de "una PENDING_REVIEW por user+plan" ───
//
// Desde el fix de doble-submit (Bug 4, ver Suite 11), submitTransferReceipt rechaza
// crear una nueva membresía PENDING_REVIEW si memberA ya tiene una pendiente para
// este plan. Varios tests de este archivo dejan membresías PENDING_REVIEW colgadas
// a propósito (ej: un admin de otro gym o un MEMBER intentando confirmar/rechazar,
// que fallan por autorización sin resolver el registro) — antes del fix convivían
// sin problema porque no había ningún chequeo. Cada test que necesita partir de un
// comprobante "nuevo" para memberA+planId debe llamar esto primero para no pisar
// contra un leftover de un test anterior.
async function clearPendingTransfersForMemberA() {
  await prisma.membership.deleteMany({
    where: { userId: memberAId, planId, transferStatus: 'PENDING_REVIEW' },
  })
}

// ─── Suite 1: Flujo feliz — alumno sube comprobante ──────────────────────────

describe('Transfer: POST /api/payments/transfer/receipt (multipart upload)', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    app = await buildApp()
  })

  afterAll(async () => {
    await app.close()
  })

  it('sin token → 401', async () => {
    const boundary = 'test-boundary-001'
    const body = buildMultipartBody(boundary, 'comprobante.jpg', Buffer.from('fake-image-bytes'))

    const res = await app.inject({
      method: 'POST',
      url: '/api/payments/transfer/receipt?planId=' + planId,
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: body,
    })

    expect(res.statusCode).toBe(401)
  })

  it('archivo HTML (aunque se llame .jpg) → 400 y no se guarda', async () => {
    const boundary = 'test-boundary-html'
    const body = buildMultipartBody(boundary, 'comprobante.jpg', Buffer.from('<script>alert(1)</script>'), 'text/html')

    const res = await app.inject({
      method: 'POST',
      url: '/api/payments/transfer/receipt?planId=' + planId,
      headers: { authorization: `Bearer ${memberAToken}`, 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: body,
    })

    expect(res.statusCode).toBe(400)
    expect(res.json().error).toMatch(/Formato no permitido/)
  })

  it('con token MEMBER pero sin planId → 400', async () => {
    const boundary = 'test-boundary-002'
    const body = buildMultipartBody(boundary, 'comprobante.jpg', Buffer.from('fake-image-bytes'))

    const res = await app.inject({
      method: 'POST',
      url: '/api/payments/transfer/receipt',  // sin ?planId
      headers: {
        'content-type': `multipart/form-data; boundary=${boundary}`,
        'authorization': `Bearer ${memberAToken}`,
      },
      payload: body,
    })

    expect(res.statusCode).toBe(400)
    expect(res.json().error).toMatch(/planId/i)
  })

  it('con planId inexistente en este gym → 404 (plan no encontrado)', async () => {
    for (const f of receiptFilesOf(memberAId)) fs.unlinkSync(path.join(RECEIPTS_DIR, f))
    // planId pertenece a gymA, pero llamamos como si fuera planId de gymB
    // submitTransferReceipt verifica { id: planId, gymId: user.gymId }
    // El token de memberA tiene gymId = gymAId, pero simulamos con planId inexistente en gymB
    const fakePlanId = '00000000-0000-0000-0000-000000000000'
    const boundary = 'test-boundary-003'
    const body = buildMultipartBody(boundary, 'comprobante.jpg', Buffer.from('fake-image-bytes'))

    const res = await app.inject({
      method: 'POST',
      url: `/api/payments/transfer/receipt?planId=${fakePlanId}`,
      headers: {
        'content-type': `multipart/form-data; boundary=${boundary}`,
        'authorization': `Bearer ${memberAToken}`,
      },
      payload: body,
    })

    expect(res.statusCode).toBe(404)
    expect(res.json().error).toMatch(/plan no encontrado/i)
    // El plan se comprueba ANTES de escribir: no queda ningún archivo huérfano del alumno
    expect(receiptFilesOf(memberAId)).toEqual([])
  })

  it('planId que no es uuid → 400 sin escribir archivo', async () => {
    for (const f of receiptFilesOf(memberAId)) fs.unlinkSync(path.join(RECEIPTS_DIR, f))
    const boundary = 'test-boundary-nouuid'
    const res = await app.inject({
      method: 'POST',
      url: '/api/payments/transfer/receipt?planId=not-a-uuid',
      headers: { authorization: `Bearer ${memberAToken}`, 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: buildMultipartBody(boundary, 'c.jpg', JPEG_BYTES),
    })
    expect(res.statusCode).toBe(400)
    expect(receiptFilesOf(memberAId)).toEqual([])
  })

  it('mimetype image/jpeg declarado pero contenido no es imagen/PDF → 400 y no se guarda', async () => {
    for (const f of receiptFilesOf(memberAId)) fs.unlinkSync(path.join(RECEIPTS_DIR, f))
    const boundary = 'test-boundary-fakejpeg'
    const res = await app.inject({
      method: 'POST',
      url: '/api/payments/transfer/receipt?planId=' + planId,
      headers: { authorization: `Bearer ${memberAToken}`, 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: buildMultipartBody(boundary, 'c.jpg', Buffer.from('<script>alert(1)</script>'), 'image/jpeg'),
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error).toMatch(/Formato no permitido/)
    expect(receiptFilesOf(memberAId)).toEqual([])
  })

  it('si ya hay una transferencia pendiente (409/400 de negocio) no deja el archivo huérfano', async () => {
    for (const f of receiptFilesOf(memberAId)) fs.unlinkSync(path.join(RECEIPTS_DIR, f))
    const mk = (b: string) => app.inject({
      method: 'POST',
      url: '/api/payments/transfer/receipt?planId=' + planId,
      headers: { authorization: `Bearer ${memberAToken}`, 'content-type': `multipart/form-data; boundary=${b}` },
      payload: buildMultipartBody(b, 'c.jpg', JPEG_BYTES),
    })
    const first = await mk('b-orphan-1')
    expect(first.statusCode).toBe(201)
    createdMembershipIds.push(first.json().id)
    const filesAfterFirst = receiptFilesOf(memberAId)
    expect(filesAfterFirst).toHaveLength(1)
    const second = await mk('b-orphan-2')
    expect(second.statusCode).toBe(400)
    expect(receiptFilesOf(memberAId)).toEqual(filesAfterFirst)
    // la extensión sale del contenido (JPEG), no del nombre
    expect(filesAfterFirst[0]).toMatch(/\.jpg$/)
    // limpiar
    for (const f of filesAfterFirst) fs.unlinkSync(path.join(RECEIPTS_DIR, f))
    await prisma.membership.deleteMany({ where: { id: first.json().id } })
  })

  // Hallazgo QA H02 (qa/reports/2026-10-30-2300/alumno-api.md): request sin
  // Content-Type multipart hacía que (request as any).file() lanzara una excepción
  // fuera del try/catch del handler, y el error handler global devolvía el stack
  // trace completo de @fastify/multipart (incluyendo rutas absolutas del filesystem)
  // en el body de la respuesta.
  it('sin Content-Type multipart → 400 limpio, sin stack trace ni rutas de filesystem', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/payments/transfer/receipt?planId=' + planId,
      headers: { authorization: `Bearer ${memberAToken}` },
      // sin content-type multipart y sin payload multipart
    })

    expect(res.statusCode).toBe(400)
    const rawBody = JSON.stringify(res.json())
    expect(rawBody).not.toMatch(/\.ts:\d+/)
    expect(rawBody).not.toMatch(/node_modules/)
    expect(rawBody).not.toMatch(/\/home\//)
    expect(res.json().error).toBe('No se recibió archivo')
  })
})

// ─── Suite 2: Flujo feliz — lógica de negocio via service directo ─────────────
//
// La lógica de submitTransferReceipt, confirmTransfer y rejectTransfer se testea
// directamente contra la DB real. Esto valida el comportamiento de negocio sin
// depender del file I/O del endpoint multipart.

describe('Transfer: submitTransferReceipt() — estado inicial correcto', () => {
  let membershipId: string

  afterAll(async () => {
    if (membershipId) {
      await prisma.membership.delete({ where: { id: membershipId } }).catch(() => {})
    }
  })

  it('crea membresía INACTIVE con transferStatus PENDING_REVIEW', async () => {
    const receiptUrl = `/uploads/receipts/${memberAId}-${Date.now()}-test.jpg`
    const membership = await submitTransferReceipt(gymAId, memberAId, planId, receiptUrl)

    membershipId = membership.id
    createdMembershipIds.push(membershipId)

    expect(membership.status).toBe('INACTIVE')
    expect(membership.transferStatus).toBe('PENDING_REVIEW')
    expect(membership.paymentMethod).toBe('transfer')
    expect(membership.transferReceiptUrl).toBe(receiptUrl)
    expect(membership.paidAt).toBeNull()
    expect(membership.planId).toBe(planId)
    expect(membership.userId).toBe(memberAId)
    // El precio se toma del plan
    expect(membership.pricePaid).toBe(30000)
    expect(membership.currency).toBe('CLP')
  })

  it('submit con plan inexistente lanza error', async () => {
    const fakePlanId = '00000000-0000-0000-0000-000000000000'
    await expect(
      submitTransferReceipt(gymAId, memberAId, fakePlanId, '/fake/url.jpg')
    ).rejects.toThrow('Plan no encontrado')
  })

  it('submit con usuario inexistente en el gym lanza error', async () => {
    const fakeUserId = '00000000-0000-0000-0000-000000000001'
    await expect(
      submitTransferReceipt(gymAId, fakeUserId, planId, '/fake/url.jpg')
    ).rejects.toThrow('Usuario no encontrado')
  })
})

// ─── Suite 3: Flujo feliz — admin confirma comprobante ───────────────────────

describe('Transfer: Admin confirma comprobante → membresía ACTIVE', () => {
  let app: FastifyInstance
  let membershipId: string

  beforeAll(async () => {
    app = await buildApp()

    // Crear comprobante pendiente directamente en DB
    await clearPendingTransfersForMemberA()
    const membership = await submitTransferReceipt(
      gymAId, memberAId, planId,
      `/uploads/receipts/confirm-test-${Date.now()}.jpg`
    )
    membershipId = membership.id
    createdMembershipIds.push(membershipId)
  })

  afterAll(async () => {
    await app.close()
  })

  it('admin sin token → 401', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/payments/transfer/${membershipId}/confirm`,
      payload: {},
    })
    expect(res.statusCode).toBe(401)
  })

  it('usuario MEMBER intenta confirmar → 403', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/payments/transfer/${membershipId}/confirm`,
      headers: { authorization: `Bearer ${memberAToken}` },
      payload: {},
    })
    expect(res.statusCode).toBe(403)
    expect(res.json().error).toMatch(/administrador/i)
  })

  it('admin de Gym B no puede confirmar comprobante de Gym A → 400', async () => {
    // confirmTransfer filtra por { id: membershipId, user: { gymId: admin.gymId } }
    // Admin B tiene gymId = gymBId, la membresía pertenece a gymA → no encontrada
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/payments/transfer/${membershipId}/confirm`,
      headers: { authorization: `Bearer ${adminBToken}` },
      payload: {},
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error).toMatch(/membresía no encontrada/i)
  })

  it('admin de Gym A confirma correctamente → membresía ACTIVE + paidAt registrado', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/payments/transfer/${membershipId}/confirm`,
      headers: { authorization: `Bearer ${adminAToken}` },
      payload: { notes: 'Transferencia verificada' },
    })

    expect(res.statusCode).toBe(200)
    const body = res.json()

    expect(body.status).toBe('ACTIVE')
    expect(body.transferStatus).toBe('CONFIRMED')
    expect(body.paidAt).not.toBeNull()
    expect(body.paymentNotes).toBe('Transferencia verificada')
    expect(body.id).toBe(membershipId)
  })

  it('tras confirmar, la membresía en DB refleja ACTIVE y paidAt', async () => {
    const membership = await prisma.membership.findUnique({ where: { id: membershipId } })
    expect(membership).not.toBeNull()
    expect(membership!.status).toBe('ACTIVE')
    expect(membership!.transferStatus).toBe('CONFIRMED')
    expect(membership!.paidAt).toBeInstanceOf(Date)
  })
})

// ─── Suite 4: Flujo de rechazo — admin rechaza comprobante ───────────────────

describe('Transfer: Admin rechaza comprobante → membresía NO queda activa', () => {
  let app: FastifyInstance
  let membershipId: string

  beforeAll(async () => {
    app = await buildApp()

    const membership = await submitTransferReceipt(
      gymAId, memberAId, planId,
      `/uploads/receipts/reject-test-${Date.now()}.jpg`
    )
    membershipId = membership.id
    createdMembershipIds.push(membershipId)
  })

  afterAll(async () => {
    await app.close()
  })

  it('admin rechaza con razón → 200, membresía INACTIVE con transferStatus REJECTED', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/payments/transfer/${membershipId}/reject`,
      headers: { authorization: `Bearer ${adminAToken}` },
      payload: { reason: 'El monto no corresponde al plan seleccionado' },
    })

    expect(res.statusCode).toBe(200)
    const body = res.json()

    expect(body.status).toBe('INACTIVE')
    expect(body.transferStatus).toBe('REJECTED')
    expect(body.paymentNotes).toBe('El monto no corresponde al plan seleccionado')
  })

  it('tras rechazar, membresía en DB es INACTIVE y nunca fue ACTIVE', async () => {
    const membership = await prisma.membership.findUnique({ where: { id: membershipId } })
    expect(membership!.status).toBe('INACTIVE')
    expect(membership!.transferStatus).toBe('REJECTED')
    expect(membership!.paidAt).toBeNull()
  })

  it('MEMBER intenta rechazar → 403', async () => {
    // Crear otra membresía para este test
    await clearPendingTransfersForMemberA()
    const other = await submitTransferReceipt(
      gymAId, memberAId, planId,
      `/uploads/receipts/reject-perm-test-${Date.now()}.jpg`
    )
    createdMembershipIds.push(other.id)

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/payments/transfer/${other.id}/reject`,
      headers: { authorization: `Bearer ${memberAToken}` },
      payload: {},
    })
    expect(res.statusCode).toBe(403)
  })

  it('admin de Gym B no puede rechazar comprobante de Gym A → 400', async () => {
    await clearPendingTransfersForMemberA()
    const other = await submitTransferReceipt(
      gymAId, memberAId, planId,
      `/uploads/receipts/reject-cross-test-${Date.now()}.jpg`
    )
    createdMembershipIds.push(other.id)

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/payments/transfer/${other.id}/reject`,
      headers: { authorization: `Bearer ${adminBToken}` },
      payload: {},
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error).toMatch(/membresía no encontrada/i)
  })
})

// ─── Suite 5: Idempotencia — no se puede procesar dos veces ──────────────────

describe('Transfer: Idempotencia — no se puede confirmar/rechazar dos veces', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    app = await buildApp()
  })

  afterAll(async () => {
    await app.close()
  })

  it('confirmar un comprobante ya confirmado → 400 "ya fue procesada"', async () => {
    await clearPendingTransfersForMemberA()
    const membership = await submitTransferReceipt(
      gymAId, memberAId, planId,
      `/uploads/receipts/idempotent-confirm-${Date.now()}.jpg`
    )
    createdMembershipIds.push(membership.id)

    // Primera confirmación → OK
    await app.inject({
      method: 'PATCH',
      url: `/api/payments/transfer/${membership.id}/confirm`,
      headers: { authorization: `Bearer ${adminAToken}` },
      payload: {},
    })

    // Segunda confirmación → debe fallar
    const res2 = await app.inject({
      method: 'PATCH',
      url: `/api/payments/transfer/${membership.id}/confirm`,
      headers: { authorization: `Bearer ${adminAToken}` },
      payload: {},
    })

    expect(res2.statusCode).toBe(400)
    expect(res2.json().error).toMatch(/ya fue procesada/i)
  })

  it('rechazar un comprobante ya rechazado → 400 "ya fue procesada"', async () => {
    await clearPendingTransfersForMemberA()
    const membership = await submitTransferReceipt(
      gymAId, memberAId, planId,
      `/uploads/receipts/idempotent-reject-${Date.now()}.jpg`
    )
    createdMembershipIds.push(membership.id)

    // Primer rechazo → OK
    await app.inject({
      method: 'PATCH',
      url: `/api/payments/transfer/${membership.id}/reject`,
      headers: { authorization: `Bearer ${adminAToken}` },
      payload: {},
    })

    // Segundo rechazo → debe fallar
    const res2 = await app.inject({
      method: 'PATCH',
      url: `/api/payments/transfer/${membership.id}/reject`,
      headers: { authorization: `Bearer ${adminAToken}` },
      payload: {},
    })

    expect(res2.statusCode).toBe(400)
    expect(res2.json().error).toMatch(/ya fue procesada/i)
  })

  it('confirmar un comprobante ya rechazado → 400 "ya fue procesada"', async () => {
    await clearPendingTransfersForMemberA()
    const membership = await submitTransferReceipt(
      gymAId, memberAId, planId,
      `/uploads/receipts/idempotent-confirm-after-reject-${Date.now()}.jpg`
    )
    createdMembershipIds.push(membership.id)

    // Rechazar primero
    await app.inject({
      method: 'PATCH',
      url: `/api/payments/transfer/${membership.id}/reject`,
      headers: { authorization: `Bearer ${adminAToken}` },
      payload: { reason: 'Comprobante borroso' },
    })

    // Intentar confirmar después del rechazo → debe fallar
    const res2 = await app.inject({
      method: 'PATCH',
      url: `/api/payments/transfer/${membership.id}/confirm`,
      headers: { authorization: `Bearer ${adminAToken}` },
      payload: {},
    })

    expect(res2.statusCode).toBe(400)
    expect(res2.json().error).toMatch(/ya fue procesada/i)
  })
})

// ─── Suite 6: GET /payments/transfer/pending ──────────────────────────────────

describe('Transfer: GET /api/payments/transfer/pending', () => {
  let app: FastifyInstance
  let pendingMembershipId: string

  beforeAll(async () => {
    app = await buildApp()

    await clearPendingTransfersForMemberA()
    const membership = await submitTransferReceipt(
      gymAId, memberAId, planId,
      `/uploads/receipts/pending-list-${Date.now()}.jpg`
    )
    pendingMembershipId = membership.id
    createdMembershipIds.push(pendingMembershipId)
  })

  afterAll(async () => {
    await app.close()
  })

  it('sin token → 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/payments/transfer/pending' })
    expect(res.statusCode).toBe(401)
  })

  it('MEMBER intenta ver pendientes → 403', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/payments/transfer/pending',
      headers: { authorization: `Bearer ${memberAToken}` },
    })
    expect(res.statusCode).toBe(403)
  })

  it('admin de Gym A ve solo los pendientes de Gym A', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/payments/transfer/pending',
      headers: { authorization: `Bearer ${adminAToken}` },
    })

    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(Array.isArray(body)).toBe(true)

    // Todos los resultados deben ser de usuarios de Gym A
    for (const item of body) {
      expect(item.transferStatus).toBe('PENDING_REVIEW')
      expect(item.user).toBeDefined()
    }

    // Nuestra membresía de test debe aparecer
    const found = body.find((m: any) => m.id === pendingMembershipId)
    expect(found).toBeDefined()
    expect(found.user.id).toBe(memberAId)
  })

  it('admin de Gym B NO ve los pendientes de Gym A', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/payments/transfer/pending',
      headers: { authorization: `Bearer ${adminBToken}` },
    })

    expect(res.statusCode).toBe(200)
    const body = res.json()

    // No debe contener la membresía de Gym A
    const found = body.find((m: any) => m.id === pendingMembershipId)
    expect(found).toBeUndefined()
  })
})

// ─── Suite 7: Desactivación de membresía previa al subir comprobante ─────────
//
// Al subir un nuevo comprobante, las membresías ACTIVE o TRIAL previas deben
// quedar INACTIVE (el alumno no puede tener dos membresías activas).

describe('Transfer: submit desactiva membresía activa previa', () => {
  let existingMembershipId: string
  let newTransferMembershipId: string

  afterAll(async () => {
    const toClean = [existingMembershipId, newTransferMembershipId].filter(Boolean)
    if (toClean.length) {
      await prisma.membership.deleteMany({ where: { id: { in: toClean } } })
    }
  })

  it('si el alumno tiene una membresía ACTIVE previa, sigue ACTIVE mientras se revisa el comprobante', async () => {
    // Este describe asume que memberA no tiene otra membresía ACTIVE/TRIAL vigente: otros
    // describes del archivo comparten memberAId y (desde el fix de no desactivar al subir
    // el comprobante) pueden dejar una activa sin confirmar/rechazar
    await prisma.membership.updateMany({ where: { userId: memberAId, status: { in: ['ACTIVE', 'TRIAL'] } }, data: { status: 'INACTIVE' } })
    // Crear membresía activa directamente en DB
    const now = new Date()
    const endsAt = new Date(now)
    endsAt.setDate(endsAt.getDate() + 30)

    const existing = await prisma.membership.create({
      data: {
        userId: memberAId,
        planId,
        status: 'ACTIVE',
        startsAt: now,
        endsAt,
        pricePaid: 30000,
        currency: 'CLP',
        paymentMethod: 'cash',
        paidAt: now,
      },
    })
    existingMembershipId = existing.id
    createdMembershipIds.push(existingMembershipId)

    // Subir comprobante de transferencia → la activa debe quedar INACTIVE
    await clearPendingTransfersForMemberA()
    const newMembership = await submitTransferReceipt(
      gymAId, memberAId, planId,
      `/uploads/receipts/deactivate-test-${Date.now()}.jpg`
    )
    newTransferMembershipId = newMembership.id
    createdMembershipIds.push(newTransferMembershipId)

    // La previa sigue ACTIVE: si el admin rechaza el comprobante, el alumno no se queda sin plan.
    // Recién se desactiva al confirmar (confirmTransfer), no al subir el comprobante.
    const reloaded = await prisma.membership.findUnique({ where: { id: existingMembershipId } })
    expect(reloaded!.status).toBe('ACTIVE')

    // La nueva es INACTIVE + PENDING_REVIEW, y extiende desde el vencimiento de la vigente
    expect(newMembership.status).toBe('INACTIVE')
    expect(newMembership.transferStatus).toBe('PENDING_REVIEW')
    expect(newMembership.startsAt.getTime()).toBe(existing.endsAt.getTime())
  })

  it('al confirmar el comprobante, la membresía previa pasa a INACTIVE y la nueva extiende desde su vencimiento', async () => {
    await prisma.membership.updateMany({ where: { userId: memberAId, status: { in: ['ACTIVE', 'TRIAL'] } }, data: { status: 'INACTIVE' } })
    const now = new Date()
    const endsAt = new Date(now)
    endsAt.setDate(endsAt.getDate() + 30)

    const existing = await prisma.membership.create({
      data: {
        userId: memberAId, planId, status: 'ACTIVE',
        startsAt: now, endsAt, pricePaid: 30000, currency: 'CLP',
        paymentMethod: 'cash', paidAt: now,
      },
    })
    createdMembershipIds.push(existing.id)

    await clearPendingTransfersForMemberA()
    const pending = await submitTransferReceipt(
      gymAId, memberAId, planId, `/uploads/receipts/confirm-test-${Date.now()}.jpg`,
    )
    createdMembershipIds.push(pending.id)

    const confirmed = await confirmTransfer(gymAId, pending.id)

    const reloadedExisting = await prisma.membership.findUnique({ where: { id: existing.id } })
    expect(reloadedExisting!.status).toBe('INACTIVE')
    expect(confirmed.status).toBe('ACTIVE')
    expect(confirmed.startsAt.getTime()).toBe(endsAt.getTime())
  })
})

// ─── Suite 8: Bug 1 (race condition) — confirm/reject concurrentes ───────────
//
// Antes del fix, dos PATCH /confirm (o /reject) simultáneos sobre la MISMA
// transferencia PENDING_REVIEW pasaban los dos el chequeo `transferStatus !==
// PENDING_REVIEW` antes de que ninguno hubiera escrito el update (check-then-act
// clásico) y devolvían 200 OK las dos veces, recalculando el período y mandando
// el email de confirmación dos veces. El fix usa updateMany({ where: { id,
// transferStatus: 'PENDING_REVIEW' } }) para que el check-y-set sea atómico.

describe('Transfer: Bug 1 — confirmar/rechazar dos veces en paralelo no es atómico', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    app = await buildApp()
  })

  afterAll(async () => {
    await app.close()
  })

  it('2 PATCH /confirm concurrentes sobre la misma transferencia → solo uno tiene efecto real', async () => {
    await clearPendingTransfersForMemberA()
    const membership = await submitTransferReceipt(
      gymAId, memberAId, planId,
      `/uploads/receipts/race-confirm-${Date.now()}.jpg`
    )
    createdMembershipIds.push(membership.id)

    vi.mocked(sendPaymentConfirmation).mockClear()

    const [res1, res2] = await Promise.all([
      app.inject({
        method: 'PATCH',
        url: `/api/payments/transfer/${membership.id}/confirm`,
        headers: { authorization: `Bearer ${adminAToken}` },
        payload: {},
      }),
      app.inject({
        method: 'PATCH',
        url: `/api/payments/transfer/${membership.id}/confirm`,
        headers: { authorization: `Bearer ${adminAToken}` },
        payload: {},
      }),
    ])

    const statusCodes = [res1.statusCode, res2.statusCode].sort()
    // Una de las dos requests gana (200) y la otra pierde (400, "ya fue procesada")
    expect(statusCodes).toEqual([200, 400])

    const loser = res1.statusCode === 400 ? res1 : res2
    expect(loser.json().error).toMatch(/ya fue procesada/i)

    // El email de confirmación se mandó una sola vez, no dos
    expect(sendPaymentConfirmation).toHaveBeenCalledTimes(1)

    // La membresía quedó en el estado final correcto, sin rastro de doble procesamiento
    const reloaded = await prisma.membership.findUnique({ where: { id: membership.id } })
    expect(reloaded!.status).toBe('ACTIVE')
    expect(reloaded!.transferStatus).toBe('CONFIRMED')
  })

  it('2 PATCH /reject concurrentes sobre la misma transferencia → solo uno tiene efecto real', async () => {
    await clearPendingTransfersForMemberA()
    const membership = await submitTransferReceipt(
      gymAId, memberAId, planId,
      `/uploads/receipts/race-reject-${Date.now()}.jpg`
    )
    createdMembershipIds.push(membership.id)

    vi.mocked(sendPaymentRejection).mockClear()

    const [res1, res2] = await Promise.all([
      app.inject({
        method: 'PATCH',
        url: `/api/payments/transfer/${membership.id}/reject`,
        headers: { authorization: `Bearer ${adminAToken}` },
        payload: { reason: 'Duplicado A' },
      }),
      app.inject({
        method: 'PATCH',
        url: `/api/payments/transfer/${membership.id}/reject`,
        headers: { authorization: `Bearer ${adminAToken}` },
        payload: { reason: 'Duplicado B' },
      }),
    ])

    const statusCodes = [res1.statusCode, res2.statusCode].sort()
    expect(statusCodes).toEqual([200, 400])

    const loser = res1.statusCode === 400 ? res1 : res2
    expect(loser.json().error).toMatch(/ya fue procesada/i)

    // El email de rechazo se mandó una sola vez, no dos
    expect(sendPaymentRejection).toHaveBeenCalledTimes(1)

    const reloaded = await prisma.membership.findUnique({ where: { id: membership.id } })
    expect(reloaded!.status).toBe('INACTIVE')
    expect(reloaded!.transferStatus).toBe('REJECTED')
  })
})

// ─── Suite 9: Bug 2 — el alumno se entera cuando le rechazan la transferencia ─

describe('Transfer: Bug 2 — email de rechazo al alumno', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    app = await buildApp()
  })

  afterAll(async () => {
    await app.close()
  })

  it('al rechazar, se llama a sendPaymentRejection con el motivo informado', async () => {
    await clearPendingTransfersForMemberA()
    const membership = await submitTransferReceipt(
      gymAId, memberAId, planId,
      `/uploads/receipts/reject-email-${Date.now()}.jpg`
    )
    createdMembershipIds.push(membership.id)

    vi.mocked(sendPaymentRejection).mockClear()

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/payments/transfer/${membership.id}/reject`,
      headers: { authorization: `Bearer ${adminAToken}` },
      payload: { reason: 'Comprobante no corresponde al monto del plan' },
    })

    expect(res.statusCode).toBe(200)
    expect(sendPaymentRejection).toHaveBeenCalledTimes(1)
    const call = vi.mocked(sendPaymentRejection).mock.calls[0]
    expect(call[0]).toBe(gymAId)
    expect(call[1]).toMatchObject({
      memberEmail: 'qa-transfer-member-a@test.local',
      reason: 'Comprobante no corresponde al monto del plan',
    })
  })

  it('si sendPaymentRejection falla, el rechazo igual responde 200 (no rompe el flujo)', async () => {
    await clearPendingTransfersForMemberA()
    const membership = await submitTransferReceipt(
      gymAId, memberAId, planId,
      `/uploads/receipts/reject-email-fail-${Date.now()}.jpg`
    )
    createdMembershipIds.push(membership.id)

    vi.mocked(sendPaymentRejection).mockRejectedValueOnce(new Error('SMTP caído'))

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/payments/transfer/${membership.id}/reject`,
      headers: { authorization: `Bearer ${adminAToken}` },
      payload: {},
    })

    expect(res.statusCode).toBe(200)
    expect(res.json().transferStatus).toBe('REJECTED')
  })
})

// ─── Suite 10: Bug 3 — validación Zod en confirm/reject + sin fuga de stack trace ─

describe('Transfer: Bug 3 — validación de body y sin fuga de stack trace de Prisma', () => {
  let app: FastifyInstance
  let membershipId: string

  beforeAll(async () => {
    app = await buildApp()

    await clearPendingTransfersForMemberA()
    const membership = await submitTransferReceipt(
      gymAId, memberAId, planId,
      `/uploads/receipts/zod-validation-${Date.now()}.jpg`
    )
    membershipId = membership.id
    createdMembershipIds.push(membershipId)
  })

  afterAll(async () => {
    await app.close()
  })

  it('confirm con "notes" como objeto en vez de string → 400 genérico, sin stack trace de Prisma', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/payments/transfer/${membershipId}/confirm`,
      headers: { authorization: `Bearer ${adminAToken}` },
      payload: { notes: { a: 1 } },
    })

    expect(res.statusCode).toBe(400)
    const rawBody = JSON.stringify(res.json())
    expect(rawBody).not.toMatch(/payments\.service\.ts/)
    expect(rawBody).not.toMatch(/\.ts:\d+/)
    expect(rawBody).not.toMatch(/node_modules/)

    // La transferencia sigue intacta — nunca llegó a tocar la DB
    const reloaded = await prisma.membership.findUnique({ where: { id: membershipId } })
    expect(reloaded!.transferStatus).toBe('PENDING_REVIEW')
  })

  it('reject con "reason" como número en vez de string → 400 genérico, sin fuga de info', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/payments/transfer/${membershipId}/reject`,
      headers: { authorization: `Bearer ${adminAToken}` },
      payload: { reason: 12345 },
    })

    expect(res.statusCode).toBe(400)
    const rawBody = JSON.stringify(res.json())
    expect(rawBody).not.toMatch(/payments\.service\.ts/)
    expect(rawBody).not.toMatch(/\.ts:\d+/)

    const reloaded = await prisma.membership.findUnique({ where: { id: membershipId } })
    expect(reloaded!.transferStatus).toBe('PENDING_REVIEW')
  })

  it('confirm/reject con body vacío sigue funcionando (notes/reason son opcionales)', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/payments/transfer/${membershipId}/confirm`,
      headers: { authorization: `Bearer ${adminAToken}` },
      payload: {},
    })

    expect(res.statusCode).toBe(200)
  })
})

// ─── Suite 11: Bug 4 (race condition) — doble submit de comprobante ─────────
//
// Hallazgo QA H01 (qa/reports/2026-10-30-2300/alumno-api.md): doble tap del botón
// o un retry de red mandaban dos POST /transfer/receipt concurrentes para el mismo
// alumno+plan. submitTransferReceipt no tenía ningún chequeo previo a la creación,
// así que los dos pasaban y quedaban dos membresías PENDING_REVIEW duplicadas con
// las mismas fechas — si el admin confirmaba ambas, el alumno quedaba con dos
// períodos pagados/registrados encimados. El fix usa un advisory lock por
// userId+planId (mismo patrón que bookClass/confirmPendingBooking en
// classes.service.ts) y un chequeo de "ya hay una PENDING_REVIEW" dentro de la
// misma transacción serializada por el lock.

describe('Transfer: Bug 4 — doble submit concurrente no duplica PENDING_REVIEW', () => {
  afterAll(async () => {
    // Aislar al resto del archivo: no dejar PENDING_REVIEW colgando para memberA+plan
    await prisma.membership.deleteMany({ where: { userId: memberAId, planId, transferStatus: 'PENDING_REVIEW' } })
  })

  it('2 submitTransferReceipt() concurrentes para el mismo userId+planId → solo una membresía PENDING_REVIEW', async () => {
    // Limpiar cualquier PENDING_REVIEW dejado por fixtures de otros suites (ej: el
    // intento fallido de admin B rechazando una transferencia de gym A deja la
    // membresía de memberA sin resolver) para aislar el conteo de esta prueba.
    await prisma.membership.deleteMany({ where: { userId: memberAId, planId, transferStatus: 'PENDING_REVIEW' } })

    const receiptA = `/uploads/receipts/race-submit-a-${Date.now()}.jpg`
    const receiptB = `/uploads/receipts/race-submit-b-${Date.now()}.jpg`

    const results = await Promise.allSettled([
      submitTransferReceipt(gymAId, memberAId, planId, receiptA),
      submitTransferReceipt(gymAId, memberAId, planId, receiptB),
    ])

    for (const r of results) {
      if (r.status === 'fulfilled') createdMembershipIds.push(r.value.id)
    }

    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')

    // Una de las dos gana y crea la membresía; la otra pierde la carrera con un error claro
    expect(fulfilled.length).toBe(1)
    expect(rejected.length).toBe(1)
    expect((rejected[0] as PromiseRejectedResult).reason.message).toMatch(/pendiente de revisión/i)

    const pendingCount = await prisma.membership.count({
      where: { userId: memberAId, planId, transferStatus: 'PENDING_REVIEW' },
    })
    expect(pendingCount).toBe(1)
  })

  it('tras una transferencia pendiente, un segundo intento secuencial (no solo concurrente) también falla', async () => {
    // Confirma que el chequeo bloquea aunque no haya carrera real: ya existe una
    // PENDING_REVIEW de la prueba anterior para memberA+planId.
    const receiptC = `/uploads/receipts/sequential-dup-${Date.now()}.jpg`
    await expect(
      submitTransferReceipt(gymAId, memberAId, planId, receiptC)
    ).rejects.toThrow(/pendiente de revisión/i)

    const pendingCount = await prisma.membership.count({
      where: { userId: memberAId, planId, transferStatus: 'PENDING_REVIEW' },
    })
    expect(pendingCount).toBe(1)
  })
})

describe('Transfer: Bug 4 (HTTP) — 2 POST /transfer/receipt concurrentes, mismo alumno+plan', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    app = await buildApp()
  })

  afterAll(async () => {
    await app.close()
    await prisma.membership.deleteMany({ where: { userId: memberAId, planId, transferStatus: 'PENDING_REVIEW' } })
  })

  it('2 POST concurrentes (mismo token, mismo plan) → solo uno responde 201, el otro 400', async () => {
    await prisma.membership.deleteMany({ where: { userId: memberAId, planId, transferStatus: 'PENDING_REVIEW' } })

    const boundary1 = 'test-boundary-race-submit-1'
    const boundary2 = 'test-boundary-race-submit-2'
    const body1 = buildMultipartBody(boundary1, 'comprobante1.jpg', JPEG_BYTES)
    const body2 = buildMultipartBody(boundary2, 'comprobante2.jpg', JPEG_BYTES)

    const [res1, res2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/payments/transfer/receipt?planId=${planId}`,
        headers: { authorization: `Bearer ${memberAToken}`, 'content-type': `multipart/form-data; boundary=${boundary1}` },
        payload: body1,
      }),
      app.inject({
        method: 'POST',
        url: `/api/payments/transfer/receipt?planId=${planId}`,
        headers: { authorization: `Bearer ${memberAToken}`, 'content-type': `multipart/form-data; boundary=${boundary2}` },
        payload: body2,
      }),
    ])

    const statusCodes = [res1.statusCode, res2.statusCode].sort()
    expect(statusCodes).toEqual([201, 400])

    const winner = res1.statusCode === 201 ? res1 : res2
    for (const f of receiptFilesOf(memberAId)) fs.unlinkSync(path.join(RECEIPTS_DIR, f))
    const loser = res1.statusCode === 400 ? res1 : res2
    expect(loser.json().error).toMatch(/pendiente de revisión/i)
    createdMembershipIds.push(winner.json().id)

    const pendingCount = await prisma.membership.count({
      where: { userId: memberAId, planId, transferStatus: 'PENDING_REVIEW' },
    })
    expect(pendingCount).toBe(1)
  })
})
