import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Pago recibido — Tribu-Box',
  robots: { index: false },
}

// Página pública a la que vuelven las pasarelas (Flow, Stripe, etc.) tras un pago.
// El alumno paga en el navegador del celular: acá solo se le indica volver a la app.
// La activación del plan la hace el servidor cuando la pasarela confirma el pago.
export default function PagoRecibidoPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-6 text-center text-neutral-200">
      <p className="mb-4 text-5xl" aria-hidden="true">✅</p>
      <h1 className="mb-3 text-2xl font-bold text-white">¡Pago recibido!</h1>
      <p className="mb-2">
        Vuelve a la app de Tribu-Box. Tu plan se activa en unos segundos, cuando la pasarela confirma el pago.
      </p>
      <p className="text-sm text-neutral-400">
        Si pasados unos minutos no ves tu plan activo, avisa a tu box.
      </p>
    </main>
  )
}
