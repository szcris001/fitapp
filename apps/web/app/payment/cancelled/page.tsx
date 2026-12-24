import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Pago no completado — Tribu-Box',
  robots: { index: false },
}

// El parámetro ?error= que envía la API NO se muestra (texto controlable desde la URL).
export default function PagoNoCompletadoPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-6 text-center text-neutral-200">
      <p className="mb-4 text-5xl" aria-hidden="true">⚠️</p>
      <h1 className="mb-3 text-2xl font-bold text-white">El pago no se completó</h1>
      <p className="mb-2">
        No se realizó ningún cobro. Vuelve a la app de Tribu-Box y vuelve a intentarlo, o paga por transferencia.
      </p>
      <p className="text-sm text-neutral-400">Si el problema continúa, avisa a tu box.</p>
    </main>
  )
}
