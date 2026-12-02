import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Política de privacidad — Tribu-Box',
  description: 'Cómo Tribu-Box trata los datos personales de los usuarios de la app y del panel.',
}

const CONTACTO = 'contacto@tribu-box.cl'
const ACTUALIZADA = '2 de diciembre de 2026'

export default function PrivacidadPage() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-12 leading-relaxed text-neutral-200">
      <h1 className="mb-2 text-3xl font-bold text-white">Política de privacidad</h1>
      <p className="mb-8 text-sm text-neutral-400">Tribu-Box · Última actualización: {ACTUALIZADA}</p>

      <Section title="1. Quiénes somos">
        <p>
          Tribu-Box es una plataforma de gestión para gimnasios y boxes de CrossFit (app móvil y panel web), operada por
          Cristian Silva Zepeda, Chile. Cada gimnasio que usa Tribu-Box decide qué alumnos y entrenadores registra y es
          responsable de esos datos frente a sus alumnos; Tribu-Box los trata en su nombre para que la app funcione.
        </p>
      </Section>

      <Section title="2. Qué datos tratamos">
        <ul className="list-disc space-y-1 pl-6">
          <li>
            <strong>Cuenta:</strong> nombre, correo electrónico, contraseña (guardada cifrada, nunca en texto plano) y rol
            (alumno, entrenador o administrador).
          </li>
          <li>
            <strong>Perfil, si el gimnasio los registra:</strong> teléfono, RUT, fecha de nacimiento, género y foto de perfil.
          </li>
          <li>
            <strong>Actividad deportiva:</strong> reservas de clases y asistencia (incluido el escaneo de QR), registros de
            fuerza (RM), resultados de WOD, progreso en gimnasia e insignias de constancia.
          </li>
          <li>
            <strong>Membresías y pagos:</strong> plan contratado, vigencia y estado de pago, y los comprobantes de
            transferencia que subas. No guardamos números de tarjeta: los procesan las pasarelas de pago.
          </li>
          <li>
            <strong>Notificaciones:</strong> un identificador del dispositivo (token de notificaciones push), solo si
            aceptas recibirlas.
          </li>
          <li>
            <strong>Datos técnicos:</strong> dirección IP y registros de errores, usados para seguridad y para corregir fallas.
          </li>
        </ul>
        <p className="mt-3">
          La app <strong>no</strong> accede a tu ubicación ni a tu micrófono, no usa publicidad y no te rastrea entre
          otras apps o sitios.
        </p>
      </Section>

      <Section title="3. Permisos del dispositivo">
        <ul className="list-disc space-y-1 pl-6">
          <li>
            <strong>Cámara:</strong> para escanear el QR de asistencia y para tomar tu foto de perfil. Solo se usa
            cuando tú lo activas.
          </li>
          <li>
            <strong>Fotos / galería:</strong> para elegir tu foto de perfil o un comprobante de pago. Solo accedemos a
            las imágenes que seleccionas.
          </li>
          <li>
            <strong>Notificaciones:</strong> para avisarte de clases, mensajes del gimnasio y vencimientos. Puedes
            desactivarlas en los ajustes de tu teléfono.
          </li>
        </ul>
      </Section>

      <Section title="4. Para qué usamos tus datos">
        <ul className="list-disc space-y-1 pl-6">
          <li>Permitirte iniciar sesión, reservar clases y registrar tus marcas.</li>
          <li>Que tu gimnasio gestione membresías, asistencia y pagos.</li>
          <li>Enviarte avisos y correos del servicio (por ejemplo, bienvenida o recuperación de contraseña).</li>
          <li>Mantener la seguridad del servicio y corregir errores.</li>
        </ul>
        <p className="mt-3">No vendemos tus datos ni los usamos para publicidad.</p>
      </Section>

      <Section title="5. Con quién se comparten">
        <p>Solo con proveedores que hacen posible el servicio, bajo sus propias condiciones de privacidad:</p>
        <ul className="mt-2 list-disc space-y-1 pl-6">
          <li>
            <strong>Tu gimnasio</strong> (administradores y entrenadores) ve los datos de sus propios alumnos. Un gimnasio
            nunca ve los datos de otro.
          </li>
          <li>
            <strong>Railway</strong>: alojamiento de la aplicación y la base de datos.
          </li>
          <li>
            <strong>Resend</strong>: envío de correos del servicio.
          </li>
          <li>
            <strong>Expo</strong>: entrega de notificaciones push.
          </li>
          <li>
            <strong>Flow y otras pasarelas de pago</strong>: procesan los pagos que se hagan por esa vía.
          </li>
          <li>
            <strong>Anthropic</strong>: los administradores y entrenadores del gimnasio disponen de análisis con
            inteligencia artificial. El análisis general usa solo totales (sin datos personales). La proyección de un
            atleta envía su nombre, sus marcas de fuerza, sus habilidades de gimnasia y su cantidad de clases asistidas
            en los últimos 90 días. No se envían correo, teléfono, RUT, contraseña ni fotos.
          </li>
        </ul>
        <p className="mt-3">También podemos entregar información si una autoridad competente lo exige conforme a la ley.</p>
      </Section>

      <Section title="6. Cuánto tiempo los conservamos">
        <p>
          Mientras tu cuenta esté activa en el gimnasio y mientras sea necesario para prestar el servicio o cumplir
          obligaciones legales (por ejemplo, registros de pagos). Puedes pedir que eliminemos tus datos según la sección 8.
        </p>
      </Section>

      <Section title="7. Seguridad">
        <p>
          Las comunicaciones viajan cifradas (HTTPS), las contraseñas se guardan con hash, las credenciales sensibles se
          cifran en la base de datos y los datos de cada gimnasio están aislados de los demás. Ningún sistema es
          infalible; si detectamos un incidente que te afecte, te avisaremos.
        </p>
      </Section>

      <Section title="8. Tus derechos">
        <p>
          Conforme a la Ley N° 19.628 sobre protección de la vida privada, puedes pedir acceso, rectificación,
          cancelación (eliminación) u oposición al tratamiento de tus datos. Escríbenos a{' '}
          <a className="text-sky-400 underline" href={`mailto:${CONTACTO}`}>
            {CONTACTO}
          </a>{' '}
          desde el correo con el que te registraste, o pídeselo directamente a tu gimnasio. Atenderemos tu solicitud a la
          brevedad.
        </p>
        <p className="mt-3">
          Las cuentas las crea tu gimnasio, por eso la eliminación de una cuenta se solicita por los medios indicados arriba.
        </p>
      </Section>

      <Section title="9. Menores de edad">
        <p>
          La app no está dirigida a menores de 14 años. Si un gimnasio inscribe a un menor, debe contar con la
          autorización de su madre, padre o representante legal.
        </p>
      </Section>

      <Section title="10. Cambios a esta política">
        <p>
          Si la actualizamos de forma importante, lo avisaremos en la app o por correo. La fecha de arriba indica la
          versión vigente.
        </p>
      </Section>

      <Section title="11. Contacto">
        <p>
          <a className="text-sky-400 underline" href={`mailto:${CONTACTO}`}>
            {CONTACTO}
          </a>
        </p>
      </Section>
    </main>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-8">
      <h2 className="mb-3 text-xl font-semibold text-white">{title}</h2>
      {children}
    </section>
  )
}
