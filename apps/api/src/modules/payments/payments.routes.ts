import path from 'path'
import fs from 'fs'
import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify'
import { authenticate, requireAdmin } from '../../middlewares/auth.middleware'
import { createCheckoutSchema, confirmTransferSchema, rejectTransferSchema, listBankMovementsSchema } from './payments.schema'
import {
  createCheckoutSession, createSelfCheckout, registerManualPayment,
  handleStripeWebhook, getPaymentHistory, getMemberMemberships, getRevenueStats,
  getEnabledGateways,
  createMercadoPagoCheckout, handleMercadoPagoWebhook,
  createFlowCheckout, handleFlowCallback,
  createKhipuCheckout, handleKhipuCallback,
  createPayUCheckout, handlePayUCallback,
  createKushkiCheckout, handleKushkiCallback,
  createOpenPayCheckout, handleOpenPayCallback,
  createMachCheckout, handleMachWebhook,
  submitTransferReceipt, getPendingTransfers, confirmTransfer, rejectTransfer,
  saveFintocLink, getFintocStatus, listBankMovements,
  confirmBankMovement, rejectBankMovement, handleFintocWebhook,
  createFintocPayCheckout, getFintocPayStatus, handleFintocPayWebhook,
  isValidHmacSha256, assertReceiptTargets,
  createFintocLinkIntent, exchangeFintocLink, syncFintocMovements,
} from './payments.service'
import { z } from 'zod'
import crypto from 'crypto'
import { prisma } from '../../lib/prisma'
import { HttpError } from '../../lib/http-error'
import { logger } from '../../lib/logger'
import { detectReceiptExt } from '../../lib/image-sniff'
import { studentGatewayGuard } from './student-gateways'

const manualPaymentSchema = z.object({
  userId: z.string().uuid(),
  planId: z.string().uuid(),
  paymentMethod: z.enum(['cash', 'transfer', 'card', 'other']),
  paymentNotes: z.string().optional(),
  invoiceType: z.enum(['boleta', 'factura']).optional(),
  receiverRut: z.string().optional(),
  receiverName: z.string().optional(),
})

/**
 * Respuesta de error de las rutas de pagos. Solo se muestra el mensaje de errores propios
 * (HttpError < 500, Error de negocio lanzado por el servicio, errores 4xx de Fastify).
 * Prisma, TypeError, fetch, etc. se loguean y el cliente recibe un mensaje genérico:
 * nunca se devuelve err.message crudo de una librería ni cuerpos de pasarela.
 */
function sendPaymentError(reply: FastifyReply, err: unknown, fallbackStatus = 400) {
  const e = err as any
  if (err instanceof HttpError) {
    if (err.statusCode < 500) return reply.status(err.statusCode).send({ error: err.message })
    logger.error({ err }, '[payments] error de pasarela')
    return reply.status(err.statusCode).send({ error: 'El pago online no está disponible por ahora' })
  }
  if (e && typeof e.code === 'string' && e.code.startsWith('FST_') && e.statusCode && e.statusCode < 500) {
    return reply.status(e.statusCode).send({ error: 'Solicitud inválida' })
  }
  if (e && e.constructor === Error) return reply.status(fallbackStatus).send({ error: e.message })
  logger.error({ err }, '[payments] error inesperado')
  return reply.status(500).send({ error: 'No se pudo procesar la solicitud' })
}

// Callbacks/webhooks públicos que quedan activos: tope por IP (como gym-billing)
const webhookRateLimit = { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }

const selfCheckoutSchema = z.object({
  planId: z.string().uuid(),
  autoRenew: z.boolean().optional().default(false),
})

export async function paymentRoutes(app: FastifyInstance) {
  // Flow (y potencialmente otras pasarelas chilenas/LATAM que confirman por POST clásico
  // de formulario) llaman a nuestra urlConfirmation/notify_url con
  // Content-Type: application/x-www-form-urlencoded (no JSON). Fastify no trae un parser
  // para ese content-type por defecto y responde 415 antes de llegar a la ruta — el
  // callback de Flow nunca se procesaría en producción. Este parser queda encapsulado a
  // este plugin (confirmado: no afecta a otros módulos) y no reemplaza el parser JSON
  // usado por Stripe/tests, que se registra aparte en index.ts.
  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string' },
    (_req, body: string, done) => {
      try {
        const params = new URLSearchParams(body)
        const parsed: Record<string, string> = {}
        for (const [key, value] of params) parsed[key] = value
        done(null, parsed)
      } catch (err) {
        done(err as Error, undefined)
      }
    },
  )

  // Admin: create Stripe checkout for a user
  app.post('/payments/checkout', { onRequest: studentGatewayGuard('stripe'), preHandler: requireAdmin }, async (request, reply) => {
    const user = request.user as any
    const parsed = createCheckoutSchema.safeParse(request.body)
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() })
    try {
      const session = await createCheckoutSession(user.gymId, parsed.data.planId, parsed.data.userId)
      return reply.send(session)
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  // Admin: register manual payment (cash/transfer/etc)
  app.post('/payments/manual', { preHandler: requireAdmin }, async (request, reply) => {
    const admin = request.user as any
    const parsed = manualPaymentSchema.safeParse(request.body)
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() })
    try {
      const result = await registerManualPayment(
        admin.gymId,
        parsed.data.userId,
        parsed.data.planId,
        parsed.data.paymentMethod,
        parsed.data.paymentNotes,
        parsed.data.invoiceType,
        parsed.data.receiverRut,
        parsed.data.receiverName,
      )
      return reply.status(201).send(result)
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  // Member: initiate their own Stripe checkout
  app.post('/payments/checkout-self', { onRequest: studentGatewayGuard('stripe'), preHandler: authenticate }, async (request, reply) => {
    const user = request.user as any
    const parsed = selfCheckoutSchema.safeParse(request.body)
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() })
    try {
      const session = await createSelfCheckout(user.userId, parsed.data.planId, parsed.data.autoRenew)
      return reply.send(session)
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  // Member: view own memberships/payments
  app.get('/payments/my-memberships', { preHandler: authenticate }, async (request, reply) => {
    const user = request.user as any
    return reply.send(await getMemberMemberships(user.userId))
  })

  // Member: toggle auto-renewal on their active membership
  app.put('/payments/my-memberships/:id/auto-renew', { preHandler: authenticate }, async (request, reply) => {
    const user = request.user as any
    const parsedParams = z.object({ id: z.string().uuid() }).safeParse(request.params)
    const parsedBody = z.object({ enabled: z.boolean() }).safeParse(request.body)
    if (!parsedParams.success || !parsedBody.success) return reply.status(400).send({ error: 'Datos inválidos' })
    const { id } = parsedParams.data
    const { enabled } = parsedBody.data

    const membership = await prisma.membership.findFirst({
      where: { id, userId: user.userId, status: 'ACTIVE' },
    })
    if (!membership) return reply.status(404).send({ error: 'Membresía no encontrada' })
    if (!membership.stripePaymentMethodId && enabled) {
      return reply.status(400).send({ error: 'No hay método de pago guardado para auto-renovación' })
    }

    const updated = await prisma.membership.update({
      where: { id },
      data: { autoRenew: enabled },
    })
    return reply.send(updated)
  })

  // Stripe webhook — un solo handler. Ruta canónica /payments/webhook/stripe (misma
  // convención que las demás pasarelas); /payments/webhook queda como alias porque no
  // sabemos cuál está configurada en el dashboard de Stripe. Quitar el alias cuando
  // el endpoint de Stripe apunte a /api/payments/webhook/stripe.
  const stripeWebhook = async (request: FastifyRequest, reply: FastifyReply) => {
    const signature = request.headers['stripe-signature'] as string
    if (!signature) return reply.status(400).send({ error: 'Sin firma Stripe' })
    try {
      const rawBody = (request as any).rawBody as Buffer
      if (!rawBody) return reply.status(400).send({ error: 'Sin raw body' })
      const result = await handleStripeWebhook(rawBody, signature)
      return reply.send(result)
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  }
  app.post('/payments/webhook/stripe', stripeWebhook) // rawBody lo guarda el parser JSON de index.ts
  app.post('/payments/webhook', stripeWebhook) // alias legado

  app.get('/payments/history', { preHandler: requireAdmin }, async (request, reply) => {
    const user = request.user as any
    return reply.send(await getPaymentHistory(user.gymId))
  })

  app.get('/payments/revenue', { preHandler: requireAdmin }, async (request, reply) => {
    const user = request.user as any
    return reply.send(await getRevenueStats(user.gymId))
  })

  // ─── Pasarelas habilitadas ────────────────────────────────────────────────
  app.get('/payments/gateways', { preHandler: authenticate }, async (request, reply) => {
    const user = request.user as any
    return reply.send({ gateways: await getEnabledGateways(user.gymId) })
  })

  // ─── Mercado Pago ─────────────────────────────────────────────────────────
  const mpCheckoutSchema = z.object({ planId: z.string().uuid(), userId: z.string().uuid().optional() })

  app.post('/payments/checkout/mercadopago', { onRequest: studentGatewayGuard('mercadopago'), preHandler: authenticate }, async (request, reply) => {
    const user = request.user as any
    const parsed = mpCheckoutSchema.safeParse(request.body)
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() })
    try {
      const targetUserId = parsed.data.userId ?? user.userId
      const result = await createMercadoPagoCheckout(user.gymId, parsed.data.planId, targetUserId)
      return reply.send(result)
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  // Webhook IPN de Mercado Pago (sin auth)
  app.post('/payments/webhook/mercadopago', { onRequest: studentGatewayGuard('mercadopago') }, async (request, reply) => {
    const xSignature = request.headers['x-signature'] as string | undefined
    const xRequestId = request.headers['x-request-id'] as string | undefined
    const body = request.body as any
    // Solo rechazar por firma ausente si hay un paymentId real en el body
    const hasPaymentId = body?.data?.id || (request.query as any)?.id
    const globalMpSecret = process.env.MERCADOPAGO_WEBHOOK_SECRET
    if (globalMpSecret && hasPaymentId && !xSignature) {
      return reply.status(401).send({ error: 'Falta header x-signature de Mercado Pago' })
    }
    try {
      await handleMercadoPagoWebhook(body, xSignature, xRequestId, request.query)
      return reply.send({ ok: true })
    } catch (err: any) {
      const status = err.message?.includes('inválida') || err.message?.includes('Falta header') ? 401 : 400
      return reply.status(status).send({ error: err.message })
    }
  })

  // ─── Flow Chile ───────────────────────────────────────────────────────────
  const flowCheckoutSchema = z.object({ planId: z.string().uuid() })

  app.post('/payments/checkout/flow', { preHandler: authenticate }, async (request, reply) => {
    const user = request.user as any
    const parsed = flowCheckoutSchema.safeParse(request.body)
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() })
    try {
      const result = await createFlowCheckout(user.gymId, parsed.data.planId, user.userId)
      return reply.send(result)
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  // Callback de Flow (redirect después de pago, sin auth)
  app.post('/payments/callback/flow', webhookRateLimit, async (request, reply) => {
    // gym, plan y usuario salen del checkout guardado (por token), nunca de la request
    const { token } = (request.body ?? {}) as any
    try {
      await handleFlowCallback(token)
      return reply.send({ ok: true })
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  // ─── Khipu Chile ──────────────────────────────────────────────────────────
  const khipuCheckoutSchema = z.object({ planId: z.string().uuid() })

  app.post('/payments/checkout/khipu', { onRequest: studentGatewayGuard('khipu'), preHandler: authenticate }, async (request, reply) => {
    const user = request.user as any
    const parsed = khipuCheckoutSchema.safeParse(request.body)
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() })
    try {
      const result = await createKhipuCheckout(user.gymId, parsed.data.planId, user.userId)
      return reply.send(result)
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  // IPN de Khipu (sin auth)
  app.post('/payments/callback/khipu', { onRequest: studentGatewayGuard('khipu') }, async (request, reply) => {
    const xKhipuSignature = request.headers['x-khipu-signature'] as string | undefined
    const rawBody = (request as any).rawBody as Buffer | undefined
    try {
      await handleKhipuCallback(request.body, xKhipuSignature, rawBody)
      return reply.send({ ok: true })
    } catch (err: any) {
      const status = err.message?.includes('inválida') || err.message?.includes('Falta header') ? 401 : 400
      return reply.status(status).send({ error: err.message })
    }
  })

  // ─── PayU LATAM ──────────────────────────────────────────────────────────────
  const payuCheckoutSchema = z.object({ planId: z.string().uuid() })

  app.post('/payments/checkout/payu', { onRequest: studentGatewayGuard('payu'), preHandler: authenticate }, async (request, reply) => {
    const user = request.user as any
    const parsed = payuCheckoutSchema.safeParse(request.body)
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() })
    try {
      const result = await createPayUCheckout(user.gymId, parsed.data.planId, user.userId)
      return reply.send(result)
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  // Confirmación de PayU (POST desde PayU a nuestro servidor)
  app.post('/payments/callback/payu', { onRequest: studentGatewayGuard('payu') }, async (request, reply) => {
    try {
      await handlePayUCallback(request.body)
      return reply.send({ ok: true })
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  // ─── Kushki ──────────────────────────────────────────────────────────────────
  const kushkiCheckoutSchema = z.object({ planId: z.string().uuid() })

  app.post('/payments/checkout/kushki', { onRequest: studentGatewayGuard('kushki'), preHandler: authenticate }, async (request, reply) => {
    const user = request.user as any
    const parsed = kushkiCheckoutSchema.safeParse(request.body)
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() })
    try {
      const result = await createKushkiCheckout(user.gymId, parsed.data.planId, user.userId)
      return reply.send(result)
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  app.post('/payments/callback/kushki', { onRequest: studentGatewayGuard('kushki') }, async (request, reply) => {
    const xKushkiToken = request.headers['x-kushki-token'] as string | undefined
    try {
      await handleKushkiCallback(request.body, xKushkiToken)
      return reply.send({ ok: true })
    } catch (err: any) {
      const status = err.message?.includes('inválido') || err.message?.includes('Falta header') || err.message?.includes('merchantId no coincide') || err.message?.includes('no tiene formato') ? 401 : 400
      return reply.status(status).send({ error: err.message })
    }
  })

  // ─── OpenPay ─────────────────────────────────────────────────────────────────
  const openpayCheckoutSchema = z.object({ planId: z.string().uuid() })

  app.post('/payments/checkout/openpay', { onRequest: studentGatewayGuard('openpay'), preHandler: authenticate }, async (request, reply) => {
    const user = request.user as any
    const parsed = openpayCheckoutSchema.safeParse(request.body)
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() })
    try {
      const result = await createOpenPayCheckout(user.gymId, parsed.data.planId, user.userId)
      return reply.send(result)
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  // Callback de OpenPay (redirect GET desde el navegador del usuario)
  app.get('/payments/callback/openpay', { onRequest: studentGatewayGuard('openpay') }, async (request, reply) => {
    try {
      await handleOpenPayCallback(request.query)
      return reply.redirect(`${process.env.FRONTEND_URL}/payment/success`)
    } catch (err: any) {
      return reply.redirect(`${process.env.FRONTEND_URL}/payment/cancelled?error=${encodeURIComponent(err.message)}`)
    }
  })

  // ─── MACH Business ───────────────────────────────────────────────────────────
  const machCheckoutSchema = z.object({ planId: z.string().uuid() })

  app.post('/payments/checkout/mach', { onRequest: studentGatewayGuard('mach'), preHandler: authenticate }, async (request, reply) => {
    const user = request.user as any
    const parsed = machCheckoutSchema.safeParse(request.body)
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() })
    try {
      const result = await createMachCheckout(user.gymId, parsed.data.planId, user.userId)
      return reply.send(result)
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  // MACH webhook (POST — MACH confirms payment)
  app.post('/payments/webhook/mach', { onRequest: studentGatewayGuard('mach') }, async (request, reply) => {
    const authorizationHeader = request.headers['authorization'] as string | undefined
    try {
      const result = await handleMachWebhook(request.body, authorizationHeader)
      return reply.send(result)
    } catch (err: any) {
      const status = err.message?.includes('inválido') || err.message?.includes('Falta header') ? 401 : 400
      return reply.status(status).send({ error: err.message })
    }
  })

  // ─── Transferencia bancaria — alumno sube comprobante ─────────────────────
  const receiptQuerySchema = z.object({ planId: z.string().uuid() })
  app.post('/payments/transfer/receipt', {
    preHandler: authenticate,
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async (request, reply) => {
    const user = request.user as any
    const parsedQuery = receiptQuerySchema.safeParse(request.query)
    if (!parsedQuery.success) return reply.status(400).send({ error: 'planId inválido' })
    const planId = parsedQuery.data.planId

    let data: any
    try {
      data = await (request as any).file()
    } catch {
      return reply.status(400).send({ error: 'No se recibió archivo' })
    }
    if (!data) return reply.status(400).send({ error: 'No se recibió archivo' })

    let filepath: string | null = null
    try {
      // Plan y alumno se comprueban ANTES de escribir nada en disco
      await assertReceiptTargets(user.gymId, user.userId, planId)

      // El tipo sale de los bytes del archivo (no del mimetype ni del nombre que declara el cliente)
      const buf: Buffer = await data.toBuffer()
      const ext = detectReceiptExt(buf)
      if (!ext) return reply.status(400).send({ error: 'Formato no permitido (JPG, PNG, WEBP o PDF)' })

      const uploadsDir = path.join(process.cwd(), 'uploads', 'receipts')
      await fs.promises.mkdir(uploadsDir, { recursive: true })
      const filename = `${user.userId}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`
      filepath = path.join(uploadsDir, filename)
      await fs.promises.writeFile(filepath, buf)
      const receiptUrl = `/uploads/receipts/${filename}`
      const membership = await submitTransferReceipt(user.gymId, user.userId, planId, receiptUrl)
      return reply.status(201).send(membership)
    } catch (err) {
      // Sin archivos huérfanos si la membresía no se pudo crear (p. ej. ya hay una pendiente)
      if (filepath) await fs.promises.unlink(filepath).catch(() => {})
      try { data.file.resume() } catch { /* stream ya consumido */ }
      return sendPaymentError(reply, err)
    }
  })

  // Admin: ver transferencias pendientes de confirmación
  app.get('/payments/transfer/pending', { preHandler: requireAdmin }, async (request, reply) => {
    const user = request.user as any
    return reply.send(await getPendingTransfers(user.gymId))
  })

  // Admin: confirmar transferencia
  app.patch('/payments/transfer/:membershipId/confirm', { preHandler: requireAdmin }, async (request, reply) => {
    const admin = request.user as any
    const { membershipId } = request.params as any
    const parsed = confirmTransferSchema.safeParse(request.body || {})
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() })
    try {
      return reply.send(await confirmTransfer(admin.gymId, membershipId, parsed.data.notes ?? undefined))
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  // Admin: rechazar transferencia
  app.patch('/payments/transfer/:membershipId/reject', { preHandler: requireAdmin }, async (request, reply) => {
    const admin = request.user as any
    const { membershipId } = request.params as any
    const parsed = rejectTransferSchema.safeParse(request.body || {})
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() })
    try {
      return reply.send(await rejectTransfer(admin.gymId, membershipId, parsed.data.reason ?? undefined))
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  // ─── Fintoc — Conciliación bancaria ──────────────────────────────────────────

  const fintocLinkSchema = z.object({
    linkToken: z.string().min(1),
    accountId: z.string().min(1),
    accountNumber: z.string().optional(),
    bankName: z.string().optional(),
    holderName: z.string().optional(),
    holderRut: z.string().optional(),
  })

  // POST /payments/fintoc/link — guarda o actualiza el link Fintoc del gym
  app.post('/payments/fintoc/link', { preHandler: requireAdmin }, async (request, reply) => {
    const admin = request.user as any
    const parsed = fintocLinkSchema.safeParse(request.body)
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() })
    try {
      const link = await saveFintocLink(admin.gymId, parsed.data.linkToken, parsed.data.accountId, {
        accountNumber: parsed.data.accountNumber,
        bankName: parsed.data.bankName,
        holderName: parsed.data.holderName,
        holderRut: parsed.data.holderRut,
      })
      return reply.status(201).send(link)
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  // GET /payments/fintoc/status — estado de conexión + pendingCount
  app.get('/payments/fintoc/status', { preHandler: requireAdmin }, async (request, reply) => {
    const admin = request.user as any
    try {
      return reply.send(await getFintocStatus(admin.gymId))
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  // POST /payments/fintoc/link-intent — widget_token para abrir el widget de Fintoc
  app.post('/payments/fintoc/link-intent', { preHandler: requireAdmin }, async (request, reply) => {
    const admin = request.user as any
    return reply.send(await createFintocLinkIntent(admin.gymId))
  })

  // POST /payments/fintoc/link/exchange — canjea el exchange token del widget y guarda el link
  const fintocExchangeSchema = z.object({ exchangeToken: z.string().min(1) })
  app.post('/payments/fintoc/link/exchange', { preHandler: requireAdmin }, async (request, reply) => {
    const admin = request.user as any
    const parsed = fintocExchangeSchema.safeParse(request.body)
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() })
    return reply.status(201).send(await exchangeFintocLink(admin.gymId, parsed.data.exchangeToken))
  })

  // POST /payments/fintoc/sync — la API consulta los movimientos a Fintoc (el cliente no los envía)
  app.post('/payments/fintoc/sync', { preHandler: requireAdmin }, async (request, reply) => {
    const admin = request.user as any
    return reply.send(await syncFintocMovements(admin.gymId))
  })

  // GET /payments/fintoc/movements — lista movimientos con filtros opcionales
  app.get('/payments/fintoc/movements', { preHandler: requireAdmin }, async (request, reply) => {
    const admin = request.user as any
    const parsed = listBankMovementsSchema.safeParse(request.query)
    if (!parsed.success) return reply.status(400).send({ error: 'Datos inválidos', details: parsed.error.flatten() })
    try {
      const result = await listBankMovements(admin.gymId, parsed.data)
      return reply.send(result)
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  // PATCH /payments/fintoc/movements/:movementId/confirm — confirmar movimiento
  app.patch('/payments/fintoc/movements/:movementId/confirm', { preHandler: requireAdmin }, async (request, reply) => {
    const admin = request.user as any
    const { movementId } = request.params as any
    const { membershipId } = (request.body as any) || {}
    if (!membershipId) return reply.status(400).send({ error: 'membershipId requerido' })
    try {
      const result = await confirmBankMovement(admin.gymId, movementId, membershipId, admin.userId)
      return reply.send(result)
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  // PATCH /payments/fintoc/movements/:movementId/reject — rechazar movimiento
  app.patch('/payments/fintoc/movements/:movementId/reject', { preHandler: requireAdmin }, async (request, reply) => {
    const admin = request.user as any
    const { movementId } = request.params as any
    const { reason } = (request.body as any) || {}
    try {
      const result = await rejectBankMovement(admin.gymId, movementId, admin.userId, reason)
      return reply.send(result)
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  // ─── Fintoc Payments (Pay by Bank) ──────────────────────────────────────────

  const fintocPayCheckoutSchema = z.object({ planId: z.string().uuid() })
  const fintocPayStatusParamsSchema = z.object({ paymentIntentId: z.string() })

  // POST /payments/checkout/fintoc-pay — inicia un payment intent Pay by Bank
  app.post('/payments/checkout/fintoc-pay', { preHandler: authenticate }, async (request, reply) => {
    const user = request.user as any
    const parsed = fintocPayCheckoutSchema.safeParse(request.body)
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() })
    try {
      const result = await createFintocPayCheckout(user.gymId, parsed.data.planId, user.userId)
      return reply.send(result)
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  // GET /payments/fintoc-pay/status/:paymentIntentId — consulta estado del intent
  app.get('/payments/fintoc-pay/status/:paymentIntentId', { preHandler: authenticate }, async (request, reply) => {
    const user = request.user as any
    const parsed = fintocPayStatusParamsSchema.safeParse(request.params)
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() })
    try {
      const result = await getFintocPayStatus(parsed.data.paymentIntentId, user.userId, user.gymId)
      if (!result) return reply.status(404).send({ error: 'Payment intent no encontrado' })
      return reply.send(result)
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  // POST /payments/webhook/fintoc-pay — webhook de Fintoc Pay by Bank (sin auth)
  app.post('/payments/webhook/fintoc-pay', webhookRateLimit, async (request, reply) => {
    const fintocSignature = request.headers['fintoc-signature'] as string | undefined
    const rawBody = (request as any).rawBody as Buffer | undefined
    try {
      const result = await handleFintocPayWebhook(request.body, rawBody ?? Buffer.from(JSON.stringify(request.body)), fintocSignature)
      return reply.send(result)
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })

  // Movimientos del webhook de conciliación: solo abonos válidos (monto entero > 0, fecha real)
  const fintocWebhookMovementsSchema = z.array(z.object({
    id: z.string().min(1).max(200),
    amount: z.number().int().positive(),
    currency: z.string().min(3).max(3).optional(),
    post_date: z.string().refine(v => !Number.isNaN(new Date(v).getTime()), 'fecha inválida'),
    description: z.string().max(500).optional(),
    sender_rut: z.string().max(20).optional(),
    sender_name: z.string().max(200).optional(),
    reference_code: z.string().max(200).optional(),
  })).max(500)

  // POST /payments/webhook/fintoc — webhook sin auth JWT, valida HMAC-SHA256
  app.post('/payments/webhook/fintoc', webhookRateLimit, async (request, reply) => {
    const signature = request.headers['fintoc-signature'] as string | undefined
    const body = request.body as any

    // La gymId viene en el payload del webhook (Fintoc la incluye en metadata)
    const rawGymId = body?.gymId ?? body?.metadata?.gymId
    if (typeof rawGymId !== 'string' || !z.string().uuid().safeParse(rawGymId).success) {
      return reply.status(400).send({ error: 'gymId requerido en payload' })
    }
    const gymId: string = rawGymId

    // Firma obligatoria con el webhookSecret del gym: el gymId viene del body, así que
    // solo es confiable si el payload está firmado con el secret de ESE gym
    if (!signature) return reply.status(401).send({ error: 'Firma Fintoc requerida' })

    const gym = await prisma.gym.findUnique({ where: { id: gymId }, select: { paymentGateways: true } })
    const webhookSecret: string | undefined = (gym?.paymentGateways as any)?.fintoc?.webhookSecret
    if (!webhookSecret) return reply.status(401).send({ error: 'Webhook Fintoc no configurado para este gimnasio' })

    const rawBody = (request as any).rawBody as Buffer | undefined
    const bodyStr = rawBody ? rawBody.toString() : JSON.stringify(body)
    if (!isValidHmacSha256(bodyStr, webhookSecret, signature)) {
      return reply.status(401).send({ error: 'Firma Fintoc inválida' })
    }

    const parsedMovements = fintocWebhookMovementsSchema.safeParse(body?.movements ?? [])
    if (!parsedMovements.success) return reply.status(400).send({ error: 'Movimientos inválidos' })

    try {
      const result = await handleFintocWebhook(gymId, parsedMovements.data)
      return reply.send(result)
    } catch (err) {
      return sendPaymentError(reply, err)
    }
  })
}
