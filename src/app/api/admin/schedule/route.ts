import configPromise from '@payload-config'
import { NextResponse } from 'next/server'
import { APIError, getPayload, type Where } from 'payload'

import { isAdminUser } from '@/access'
import { APPOINTMENT_COLORS } from '@/collections/Appointments'
import {
  formatKyivTime,
  getKyivDateString,
  getKyivDayOfWeek,
  getKyivDayRangeUtc,
  isValidDateString,
  kyivDateTimeToUtc,
  SHOP_TIMEZONE,
} from '@/lib/availability'
import { extractRelationshipId } from '@/lib/booking'
import { getMediaUrl } from '@/lib/storefront'
import type { Appointment } from '@/payload-types'
import { TIME_REGEX, timeToMinutes } from '@/utilities/time'

function shiftKyivDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0)).toISOString().slice(0, 10)
}

/** Returns Monday..Sunday `YYYY-MM-DD` array containing `dateStr`. */
function getWeekDays(dateStr: string): string[] {
  const dow = getKyivDayOfWeek(dateStr) // 0=Sun..6=Sat
  const offsetFromMonday = dow === 0 ? -6 : 1 - dow
  const monday = shiftKyivDate(dateStr, offsetFromMonday)
  return Array.from({ length: 7 }, (_, i) => shiftKyivDate(monday, i))
}

function isValidAppointmentColor(value: unknown): value is (typeof APPOINTMENT_COLORS)[number] {
  return (
    typeof value === 'string' &&
    (APPOINTMENT_COLORS as readonly string[]).includes(value)
  )
}

async function getActorContext(request: Request) {
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: request.headers })
  if (!user) {
    return { payload, user: null, isAdmin: false, barberProfileId: null }
  }

  const isAdmin = isAdminUser(user)
  const barberProfileId = extractRelationshipId(
    (user as { barberProfile?: unknown }).barberProfile,
  )

  return { payload, user, isAdmin, barberProfileId }
}

export async function GET(request: Request) {
  const { payload, user, isAdmin, barberProfileId } = await getActorContext(request)
  if (!user) {
    return NextResponse.json({ error: 'Необхідна авторизація.' }, { status: 401 })
  }
  if (!isAdmin && !barberProfileId) {
    return NextResponse.json(
      { error: 'Профіль барбера не привʼязаний до облікового запису.' },
      { status: 403 },
    )
  }

  const { searchParams } = new URL(request.url)
  const modeParam = searchParams.get('mode')
  const mode: 'day' | 'week' = modeParam === 'week' ? 'week' : 'day'
  const dateParam = searchParams.get('date')
  const date = dateParam || getKyivDateString(new Date())
  const barberIdParam = searchParams.get('barberId')

  if (!isValidDateString(date)) {
    return NextResponse.json(
      { error: 'Параметр date має бути у форматі YYYY-MM-DD.' },
      { status: 400 },
    )
  }

  const weekDays = getWeekDays(date)
  const rangeStartUtc =
    mode === 'week'
      ? getKyivDayRangeUtc(weekDays[0]).dayStartUtc
      : getKyivDayRangeUtc(date).dayStartUtc
  const rangeEndUtc =
    mode === 'week'
      ? getKyivDayRangeUtc(weekDays[6]).dayEndUtc
      : getKyivDayRangeUtc(date).dayEndUtc

  const rangeStartIso = rangeStartUtc.toISOString()
  const rangeEndIso = rangeEndUtc.toISOString()

  const [barbersRes, servicesRes] = await Promise.all([
    payload.find({
      collection: 'barbers',
      where: { isActive: { equals: true } },
      sort: 'id',
      limit: 50,
      depth: 1,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'services',
      where: { isActive: { equals: true } },
      sort: 'price',
      limit: 100,
      depth: 0,
      overrideAccess: true,
    }),
  ])

  const requestedBarberId =
    barberIdParam && /^\d+$/.test(barberIdParam) ? Number(barberIdParam) : null
  const selectedBarberId =
    mode === 'week'
      ? requestedBarberId ?? (!isAdmin ? barberProfileId : null) ?? barbersRes.docs[0]?.id ?? null
      : null

  const appointmentWhere: Where = {
    and: [
      { startTime: { less_than: rangeEndIso } },
      { endTime: { greater_than: rangeStartIso } },
      ...(mode === 'week' && selectedBarberId
        ? [{ barber: { equals: selectedBarberId } }]
        : []),
    ],
  }

  const blockedWhere: Where = {
    and: [
      { startTime: { less_than: rangeEndIso } },
      { endTime: { greater_than: rangeStartIso } },
      ...(mode === 'week' && selectedBarberId
        ? [{ barber: { equals: selectedBarberId } }]
        : []),
    ],
  }

  const [appointmentsRes, blockedRes] = await Promise.all([
    payload.find({
      collection: 'appointments',
      where: appointmentWhere,
      sort: 'startTime',
      limit: 500,
      depth: 0,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'blocked-slots',
      where: blockedWhere,
      sort: 'startTime',
      limit: 500,
      depth: 0,
      overrideAccess: true,
    }),
  ])

  const serviceById = new Map(servicesRes.docs.map((s) => [s.id, s]))

  const missingServiceIds = Array.from(
    new Set(
      appointmentsRes.docs
        .map((a) => extractRelationshipId(a.service))
        .filter((id): id is number => id !== null && !serviceById.has(id)),
    ),
  )

  if (missingServiceIds.length > 0) {
    const extraServices = await payload.find({
      collection: 'services',
      where: { id: { in: missingServiceIds } },
      limit: missingServiceIds.length,
      depth: 0,
      overrideAccess: true,
    })
    for (const s of extraServices.docs) {
      serviceById.set(s.id, s)
    }
  }

  let totalActive = 0
  let confirmedCount = 0
  let pendingCount = 0
  let expectedRevenue = 0

  const appointments = appointmentsRes.docs.map((appt) => {
    const serviceId = extractRelationshipId(appt.service) ?? 0
    const barberId = extractRelationshipId(appt.barber) ?? 0
    const svc = serviceById.get(serviceId)
    const snapshotPrice = typeof appt.price === 'number' ? appt.price : (svc?.price ?? 0)
    const isOwnOrAdmin = isAdmin || barberId === barberProfileId

    if (isOwnOrAdmin) {
      if (appt.status !== 'cancelled' && appt.status !== 'no_show') {
        totalActive += 1
        expectedRevenue += snapshotPrice
      }
      if (appt.status === 'confirmed') confirmedCount += 1
      if (appt.status === 'pending') pendingCount += 1
    }

    const startDate = new Date(appt.startTime)
    const endDate = new Date(appt.endTime)
    const localDate = getKyivDateString(startDate)

    if (!isOwnOrAdmin) {
      return {
        id: appt.id,
        barberId,
        serviceId: 0,
        serviceTitle: 'Зайнято',
        servicePrice: null as number | null,
        serviceDuration: svc?.durationMinutes ?? 60,
        startTime: appt.startTime,
        endTime: appt.endTime,
        localDate,
        localStartTime: formatKyivTime(startDate),
        localEndTime: formatKyivTime(endDate),
        clientName: 'Зайнято',
        clientPhone: '',
        clientTelegram: null as string | null,
        notes: null as string | null,
        color: 'default' as const,
        status: appt.status,
        canEdit: false,
      }
    }

    return {
      id: appt.id,
      barberId,
      serviceId,
      serviceTitle: svc?.title ?? 'Послуга',
      servicePrice: snapshotPrice,
      serviceDuration: svc?.durationMinutes ?? 60,
      startTime: appt.startTime,
      endTime: appt.endTime,
      localDate,
      localStartTime: formatKyivTime(startDate),
      localEndTime: formatKyivTime(endDate),
      clientName: appt.clientName,
      clientPhone: appt.clientPhone,
      clientTelegram: appt.clientTelegram ?? null,
      notes: appt.notes ?? null,
      color: appt.color ?? 'default',
      status: appt.status,
      canEdit: true,
    }
  })

  const blockedSlots = blockedRes.docs.map((slot) => {
    const startDate = new Date(slot.startTime)
    const endDate = new Date(slot.endTime)
    const barberId = extractRelationshipId(slot.barber) ?? 0
    return {
      id: slot.id,
      barberId,
      startTime: slot.startTime,
      endTime: slot.endTime,
      localDate: getKyivDateString(startDate),
      localStartTime: formatKyivTime(startDate),
      localEndTime: formatKyivTime(endDate),
      reason: slot.reason ?? null,
      canEdit: isAdmin || barberId === barberProfileId,
    }
  })

  const barbers = barbersRes.docs.map((b) => ({
    id: b.id,
    name: b.name,
    grade: b.grade ?? 'barber',
    photoUrl: getMediaUrl(b.photo),
    workingHours: b.workingHours ?? [],
  }))

  const services = servicesRes.docs.map((s) => ({
    id: s.id,
    title: s.title,
    durationMinutes: s.durationMinutes,
    price: s.price,
    seniorPrice: s.seniorPrice ?? null,
    topPrice: s.topPrice ?? null,
    barberIds: (s.barbers ?? [])
      .map((b) => extractRelationshipId(b))
      .filter((id): id is number => id !== null),
  }))

  return NextResponse.json({
    mode,
    date,
    weekDays,
    selectedBarberId,
    timezone: SHOP_TIMEZONE,
    dayOfWeek: getKyivDayOfWeek(date),
    actor: {
      role: isAdmin ? 'admin' : 'barber',
      barberProfileId,
    },
    barbers,
    services,
    appointments,
    blockedSlots,
    summary: {
      totalActive,
      confirmedCount,
      pendingCount,
      expectedRevenue,
    },
  })
}

type PostBody =
  | {
      kind?: 'appointment'
      barberId?: unknown
      serviceId?: unknown
      date?: unknown
      startTime?: unknown
      clientName?: unknown
      clientPhone?: unknown
      clientTelegram?: unknown
      notes?: unknown
      color?: unknown
      status?: unknown
    }
  | {
      kind: 'blocked-slot'
      barberId?: unknown
      date?: unknown
      startTime?: unknown
      endTime?: unknown
      reason?: unknown
    }

export async function POST(request: Request) {
  const { payload, user, isAdmin, barberProfileId } = await getActorContext(request)
  if (!user) {
    return NextResponse.json({ error: 'Необхідна авторизація.' }, { status: 401 })
  }
  if (!isAdmin && !barberProfileId) {
    return NextResponse.json(
      { error: 'Профіль барбера не привʼязаний до облікового запису.' },
      { status: 403 },
    )
  }

  let body: PostBody
  try {
    body = (await request.json()) as PostBody
  } catch {
    return NextResponse.json({ error: 'Некоректний JSON.' }, { status: 400 })
  }

  const barberId = Number(body.barberId)
  const date = typeof body.date === 'string' ? body.date : ''
  const startTime = typeof body.startTime === 'string' ? body.startTime : ''

  if (!Number.isInteger(barberId) || barberId <= 0) {
    return NextResponse.json({ error: 'Оберіть барбера.' }, { status: 400 })
  }
  if (!isAdmin && barberId !== barberProfileId) {
    return NextResponse.json(
      { error: 'Ви можете створювати записи та блокування лише у своєму графіку.' },
      { status: 403 },
    )
  }
  if (!isValidDateString(date) || !TIME_REGEX.test(startTime)) {
    return NextResponse.json({ error: 'Вкажіть коректну дату та час початку.' }, { status: 400 })
  }

  if (body.kind === 'blocked-slot') {
    const endTime = typeof body.endTime === 'string' ? body.endTime : ''
    if (!TIME_REGEX.test(endTime) || timeToMinutes(endTime) <= timeToMinutes(startTime)) {
      return NextResponse.json(
        { error: 'Час завершення має бути пізніше за час початку.' },
        { status: 400 },
      )
    }

    const startUtc = kyivDateTimeToUtc(date, startTime).toISOString()
    const endUtc = kyivDateTimeToUtc(date, endTime).toISOString()
    const reason = typeof body.reason === 'string' ? body.reason.trim() : undefined

    const created = await payload.create({
      collection: 'blocked-slots',
      overrideAccess: true,
      user,
      data: {
        barber: barberId,
        startTime: startUtc,
        endTime: endUtc,
        ...(reason ? { reason } : {}),
      },
    })

    return NextResponse.json({ blockedSlot: created }, { status: 201 })
  }

  const serviceId = Number(body.serviceId)
  const clientName = typeof body.clientName === 'string' ? body.clientName.trim() : ''
  const clientPhone = typeof body.clientPhone === 'string' ? body.clientPhone.trim() : ''
  const clientTelegram =
    typeof body.clientTelegram === 'string' && body.clientTelegram.trim()
      ? body.clientTelegram.trim()
      : undefined
  const notes =
    typeof body.notes === 'string' && body.notes.trim() ? body.notes.trim() : undefined
  const color = isValidAppointmentColor(body.color) ? body.color : 'default'
  const status = (
    typeof body.status === 'string' ? body.status : 'confirmed'
  ) as Appointment['status']

  if (!Number.isInteger(serviceId) || serviceId <= 0) {
    return NextResponse.json({ error: 'Оберіть послугу.' }, { status: 400 })
  }
  if (clientName.length < 2) {
    return NextResponse.json({ error: "Вкажіть ім'я клієнта." }, { status: 400 })
  }
  if (!/^\+?[\d\s()-]{9,20}$/.test(clientPhone)) {
    return NextResponse.json({ error: 'Невірний формат телефону.' }, { status: 400 })
  }

  const startUtc = kyivDateTimeToUtc(date, startTime).toISOString()

  try {
    const created = await payload.create({
      collection: 'appointments',
      overrideAccess: true,
      user,
      data: {
        barber: barberId,
        service: serviceId,
        startTime: startUtc,
        endTime: startUtc,
        clientName,
        clientPhone,
        ...(clientTelegram ? { clientTelegram } : {}),
        ...(notes ? { notes } : {}),
        color,
        status,
      },
    })
    return NextResponse.json({ appointment: created }, { status: 201 })
  } catch (err) {
    if (err instanceof APIError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    throw err
  }
}

export async function PATCH(request: Request) {
  const { payload, user, isAdmin, barberProfileId } = await getActorContext(request)
  if (!user) {
    return NextResponse.json({ error: 'Необхідна авторизація.' }, { status: 401 })
  }
  if (!isAdmin && !barberProfileId) {
    return NextResponse.json(
      { error: 'Профіль барбера не привʼязаний до облікового запису.' },
      { status: 403 },
    )
  }

  let body: {
    appointmentId?: unknown
    status?: unknown
    notes?: unknown
    color?: unknown
    barberId?: unknown
    date?: unknown
    startTime?: unknown
  }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return NextResponse.json({ error: 'Некоректний JSON.' }, { status: 400 })
  }

  const appointmentId = Number(body.appointmentId)
  if (!Number.isInteger(appointmentId) || appointmentId <= 0) {
    return NextResponse.json({ error: 'Некоректний appointmentId.' }, { status: 400 })
  }

  const existing = await payload
    .findByID({
      collection: 'appointments',
      id: appointmentId,
      depth: 0,
      overrideAccess: true,
    })
    .catch(() => null)

  if (!existing) {
    return NextResponse.json({ error: 'Запис не знайдено.' }, { status: 404 })
  }

  const existingBarberId = extractRelationshipId(existing.barber)
  if (!isAdmin && existingBarberId !== barberProfileId) {
    return NextResponse.json(
      { error: 'Ви можете редагувати лише власні записи.' },
      { status: 403 },
    )
  }

  const updateData: Record<string, unknown> = {}

  if (typeof body.status === 'string') {
    updateData.status = body.status
  }
  if (body.notes !== undefined) {
    updateData.notes = typeof body.notes === 'string' ? body.notes : ''
  }
  if (isValidAppointmentColor(body.color)) {
    updateData.color = body.color
  }
  if (body.barberId !== undefined) {
    const barberId = Number(body.barberId)
    if (!Number.isInteger(barberId) || barberId <= 0) {
      return NextResponse.json({ error: 'Некоректний barberId.' }, { status: 400 })
    }
    if (!isAdmin && barberId !== barberProfileId) {
      return NextResponse.json(
        { error: 'Барбер не може переносити запис до іншого майстра.' },
        { status: 403 },
      )
    }
    updateData.barber = barberId
  }
  if (typeof body.date === 'string' && typeof body.startTime === 'string') {
    if (!isValidDateString(body.date) || !TIME_REGEX.test(body.startTime)) {
      return NextResponse.json({ error: 'Некоректна дата або час.' }, { status: 400 })
    }
    updateData.startTime = kyivDateTimeToUtc(body.date, body.startTime).toISOString()
  }

  try {
    const updated = await payload.update({
      collection: 'appointments',
      id: appointmentId,
      overrideAccess: true,
      user,
      data: updateData,
    })
    return NextResponse.json({ appointment: updated })
  } catch (err) {
    if (err instanceof APIError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    throw err
  }
}

export async function DELETE(request: Request) {
  const { payload, user, isAdmin, barberProfileId } = await getActorContext(request)
  if (!user) {
    return NextResponse.json({ error: 'Необхідна авторизація.' }, { status: 401 })
  }
  if (!isAdmin && !barberProfileId) {
    return NextResponse.json(
      { error: 'Профіль барбера не привʼязаний до облікового запису.' },
      { status: 403 },
    )
  }

  const { searchParams } = new URL(request.url)
  const blockedSlotId = Number(searchParams.get('blockedSlotId'))

  if (!Number.isInteger(blockedSlotId) || blockedSlotId <= 0) {
    return NextResponse.json({ error: 'Некоректний blockedSlotId.' }, { status: 400 })
  }

  const slot = await payload
    .findByID({
      collection: 'blocked-slots',
      id: blockedSlotId,
      depth: 0,
      overrideAccess: true,
    })
    .catch(() => null)

  if (!slot) {
    return NextResponse.json({ error: 'Блокування не знайдено.' }, { status: 404 })
  }

  if (!isAdmin && extractRelationshipId(slot.barber) !== barberProfileId) {
    return NextResponse.json(
      { error: 'Ви можете видаляти лише власні блокування.' },
      { status: 403 },
    )
  }

  await payload.delete({
    collection: 'blocked-slots',
    id: blockedSlotId,
    overrideAccess: true,
    user,
  })

  return NextResponse.json({ deleted: true })
}
