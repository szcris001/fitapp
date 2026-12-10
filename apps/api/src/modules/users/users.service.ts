import bcrypt from 'bcryptjs'
import crypto from 'crypto'
import { prisma } from '../../lib/prisma'
import { CreateUserInput, UpdateUserInput } from './users.schema'
import { handlePrismaError } from '../../lib/prismaError'
import { sendUserWelcomeEmail } from '../../lib/email'
import { getBenchmarkHistory } from '../analytics/benchmark.service'

export async function listUsers(gymId: string, status?: string, role?: string) {
  const where: any = { gymId }

  if (role) {
    const roles = role.split(',').map(r => r.trim())
    where.role = { in: roles }
  } else {
    where.role = 'MEMBER'
  }

  const users = await prisma.user.findMany({
    where,
    include: {
      // Membresía actual para la lista: la última que no sea una transferencia en revisión
      // (el plan vigente sigue activo mientras el admin revisa el comprobante)
      memberships: {
        where: { OR: [{ transferStatus: null }, { transferStatus: { not: 'PENDING_REVIEW' } }] },
        orderBy: { createdAt: 'desc' },
        include: { plan: { select: { id: true, name: true } } },
      },
    },
    orderBy: { createdAt: 'desc' },
  })

  // "La membresía actual" es la ACTIVE/TRIAL vigente si existe, no simplemente la más
  // reciente por createdAt — un alumno con una membresía ACTIVE y, después, una
  // transferencia RECHAZADA más nueva, quedaba mostrado como "Inactivo" en la lista
  // (take:1 por createdAt agarraba la rechazada) aunque su ficha sí mostraba "Activo"
  // (QA 2026-10-30, H01).
  const withCurrentMembership = users.map(u => {
    const current = u.memberships.find(m => m.status === 'ACTIVE' || m.status === 'TRIAL') ?? u.memberships[0]
    return { ...u, memberships: current ? [current] : [] }
  })

  const filtered = status && status !== 'all'
    ? withCurrentMembership.filter(u => u.memberships[0]?.status === status)
    : withCurrentMembership

  return filtered // passwordHash lo omite el cliente de Prisma (lib/prisma.ts)
}

export async function getUserById(gymId: string, userId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, gymId },
    include: {
      memberships: {
        orderBy: { createdAt: 'desc' },
        include: { plan: { select: { name: true, durationDays: true, priceCents: true, currency: true } } },
      },
      rmRecords: { orderBy: { recordedAt: 'desc' } },
      gymnasticProgress: { orderBy: { achievedAt: 'desc' } },
      consistencyBadges: { orderBy: { periodStart: 'desc' } },
      pillarAwardsReceived: { include: { pillar: true }, orderBy: { awardedAt: 'desc' } },
      gym: { select: { consistencyIncentiveText: true } },
      bookings: {
        where: { status: 'ATTENDED' },
        orderBy: { attendedAt: 'desc' },
        take: 20,
        select: {
          id: true, attendedAt: true,
          class: { select: { startsAt: true, classType: { select: { name: true } } } },
        },
      },
      _count: { select: { bookings: { where: { status: 'ATTENDED' } } } },
    },
  })
  if (!user) throw new Error('Usuario no encontrado')

  // Progreso de benchmarks del alumno: une las dos vías de carga (en clase, vía
  // WodResult con wod.benchmarkId; y por su cuenta, vía BenchmarkResult) en una
  // sola lista ordenada por fecha, cada entrada marcada con su origen (source).
  // Ver benchmark.service.ts#getBenchmarkHistory.
  const benchmarkHistory = await getBenchmarkHistory(gymId, userId)

  return { ...user, benchmarkHistory }
}

// sendWelcome=false: alta sin correo (cargas masivas, ej. migrar alumnos de otro sistema); el alumno
// entra luego con "¿Olvidaste tu contraseña?".
export async function createUser(gymId: string | null, data: CreateUserInput, opts: { sendWelcome?: boolean } = {}) {
  if (!gymId) throw new Error('Operación no permitida: el usuario no tiene un gimnasio asignado')

  const roleLabel: Record<string, string> = { MEMBER: 'alumno', COACH: 'coach', ADMIN: 'administrador' }

  const existingEmail = await prisma.user.findFirst({ where: { gymId, email: data.email } })
  if (existingEmail) {
    const label = roleLabel[existingEmail.role] ?? existingEmail.role
    throw new Error(`El email ya está registrado en este gimnasio como ${label}`)
  }

  if (data.rut) {
    const existingRut = await prisma.user.findFirst({ where: { gymId, rut: data.rut } })
    if (existingRut) {
      const label = roleLabel[existingRut.role] ?? existingRut.role
      throw new Error(`El RUT ya está registrado en este gimnasio como ${label} (${existingRut.name})`)
    }
  }

  // Password descartable: nadie la usa ni la ve — el usuario elige la suya real vía
  // el link del correo de bienvenida (mismo mecanismo que "olvidé mi contraseña").
  const passwordHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10)

  let created
  try {
    created = await prisma.user.create({
      data: {
        gymId,
        name: data.name,
        email: data.email,
        passwordHash,
        phone: data.phone,
        gender: data.gender,
        birthDate: data.birthDate ? new Date(data.birthDate) : undefined,
        source: data.source,
        role: data.role || 'MEMBER',
        rut: data.rut || null,
        mustChangePassword: true, // defensivo: la hash generada arriba nunca debería usarse
      },
    })
  } catch (err) {
    handlePrismaError(err)
  }

  if (opts.sendWelcome === false) return created

  try {
    const gym = await prisma.gym.findUnique({ where: { id: gymId }, select: { name: true } })
    const token = crypto.randomBytes(32).toString('hex')
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000) // 1 hora, igual que forgot-password
    await prisma.passwordResetToken.create({ data: { userId: created.id, token, expiresAt } })
    const resetUrl = `${process.env.FRONTEND_URL}/reset-password?token=${token}`
    await sendUserWelcomeEmail({
      userName: created.name,
      userEmail: created.email,
      gymName: gym?.name ?? 'Tribu-Box',
      resetUrl,
    })
  } catch (err) {
    // No debe romper el alta si el correo falla (mismo patrón que sendWelcomeEmail
    // en superadmin.routes.ts) — el admin puede mandar "olvidé mi contraseña" a mano.
    console.error('[Users] Error enviando welcome email', err)
  }

  return created
}

// Cuenta los ADMIN del gym sin contar a userId — usado antes de bajarle el rol a un
// ADMIN o de borrar su cuenta, para no dejar el gym sin nadie que lo administre.
export async function countOtherAdmins(gymId: string, userId: string) {
  return prisma.user.count({ where: { gymId, role: 'ADMIN', NOT: { id: userId } } })
}

export async function updateUser(gymId: string | null, userId: string, data: UpdateUserInput) {
  if (!gymId) throw new Error('Operación no permitida: el usuario no tiene un gimnasio asignado')

  const user = await prisma.user.findFirst({ where: { id: userId, gymId } })
  if (!user) throw new Error('Usuario no encontrado')

  if (user.role === 'ADMIN' && data.role && data.role !== 'ADMIN') {
    if (await countOtherAdmins(gymId, userId) === 0) {
      throw new Error('No puedes quitarle el rol de administrador: es el único administrador del gimnasio')
    }
  }

  if (data.email) {
    const existing = await prisma.user.findFirst({ where: { gymId, email: data.email, NOT: { id: userId } } })
    if (existing) throw new Error('El email ya está en uso en este gimnasio')
  }

  if (data.rut) {
    const existingRut = await prisma.user.findFirst({ where: { gymId, rut: data.rut, NOT: { id: userId } } })
    if (existingRut) throw new Error(`El RUT ya está registrado en este gimnasio (${existingRut.name})`)
  }

  try {
    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        name: data.name,
        email: data.email,
        phone: data.phone,
        gender: data.gender,
        birthDate: data.birthDate ? new Date(data.birthDate) : undefined,
        source: data.source,
        role: data.role,
        ...(data.rut !== undefined && { rut: data.rut || null }),
      },
    })
    return updated
  } catch (err) {
    handlePrismaError(err)
  }
}
