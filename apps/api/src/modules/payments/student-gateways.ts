import type { FastifyReply, FastifyRequest } from 'fastify'

/**
 * Lista permitida CENTRAL de pasarelas para pagos de alumnos (membresías).
 *
 * Decisión del dueño: los alumnos pagan solo con Flow, Fintoc Pay y transferencia con
 * comprobante (la transferencia no es una pasarela de `Gym.paymentGateways`; siempre
 * está disponible). El resto (Stripe, Mercado Pago, Khipu, PayU, Kushki, OpenPay, MACH)
 * queda OCULTO: su código sigue en el módulo, pero sus rutas de checkout/callback
 * responden 404 y el servicio no activa membresías aunque el gym las tenga configuradas.
 *
 * Fail-closed: lo que no esté en esta lista está deshabilitado. Para volver a exponer
 * una pasarela hay que agregarla aquí de forma explícita (y revisar su seguridad antes).
 * Los ids son las claves de `Gym.paymentGateways`.
 */
export const STUDENT_GATEWAYS = ['flow', 'fintocPayments'] as const

export function isStudentGatewayEnabled(gateway: string): boolean {
  return (STUDENT_GATEWAYS as readonly string[]).includes(gateway)
}

/** Filtra una lista de ids de pasarela dejando solo las permitidas para alumnos */
export function filterStudentGateways(gateways: string[]): string[] {
  return gateways.filter(isStudentGatewayEnabled)
}

/**
 * Hook onRequest para las rutas de pasarelas ocultas: 404 genérico (no revela que la
 * ruta existe ni qué pasarelas tiene el gym). Corre antes de auth, parseo de body y rate limit.
 */
export function studentGatewayGuard(gateway: string) {
  return async (_request: FastifyRequest, reply: FastifyReply) => {
    if (!isStudentGatewayEnabled(gateway)) {
      return reply.status(404).send({ error: 'No encontrado' })
    }
  }
}
