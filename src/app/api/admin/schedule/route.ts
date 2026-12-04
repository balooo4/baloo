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
import { isValidPhone, normalizePhone } from '@/lib/phone'
import {
  extractAppointmentServiceIds,
  resolveBarberGradeInfo,
  resolveServicesTotals,
} from '@/lib/pricing'
import { getMediaUrl } from '@/lib/storefront'
import {
  type EffectiveWorkHours,
  getEffectiveWorkHoursMap,
  scheduleKey,
} from '@/lib/work-schedule'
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
  const mode: 'day' | 'week' | 'month' | 'range' =
    modeParam === 'week'
      ? 'week'
      : modeParam === 'month'
        ? 'month'
        : modeParam === 'range'
          ? 'range'
          : 'day'
  const dateParam = searchParams.get('date')
  const date = dateParam || getKyivDateString(new Date())
  const barberIdParam = searchParams.get('barberId')

  if (!isValidDateString(date)) {
    return NextResponse.json(
      { error: 'Параметр date має бути у форматі YYYY-MM-DD.' },
      { status: 400 },
    )
  }

  const requestedBarberId =
    barberIdParam && /^\d+$/.test(barberIdParam) ? Number(barberIdParam) : null

  if (mode === 'month') {
    const barberIdsParam = searchParams.get('barberIds')
    const parsedBarberIds = barberIdsParam
      ? barberIdsParam
          .split(',')
          .map((s) => s.trim())
          .filter((s) => /^\d+$/.test(s))
          .map(Number)
      : []

    const scopedBarberIds = !isAdmin
      ? barberProfileId
        ? [barberProfileId]
        : []
      : requestedBarberId
        ? [requestedBarberId]
        : parsedBarberIds

    const [yearNum, monthNum] = date.split('-').map(Number)
    const daysInMonth = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate()
    const monthPrefix = `${yearNum}-${String(monthNum).padStart(2, '0')}`
    const monthDates = Array.from(
      { length: daysInMonth },
      (_, idx) => `${monthPrefix}-${String(idx + 1).padStart(2, '0')}`,
    )

    const monthStartUtc = getKyivDayRangeUtc(monthDates[0]).dayStartUtc
    const monthEndUtc = getKyivDayRangeUtc(monthDates[monthDates.length - 1]).dayEndUtc
    const monthStartIso = monthStartUtc.toISOString()
    const monthEndIso = monthEndUtc.toISOString()

    const barbersRes = await payload.find({
      collection: 'barbers',
      where: {
        and: [
          { isActive: { equals: true } },
          ...(scopedBarberIds.length > 0 ? [{ id: { in: scopedBarberIds } }] : []),
        ],
      },
      limit: 50,
      depth: 0,
      overrideAccess: true,
    })

    const targetBarberIds = barbersRes.docs.map((b) => b.id)

    const [appointmentsRes, blockedRes] =
      targetBarberIds.length === 0
        ? [{ docs: [] }, { docs: [] }]
        : await Promise.all([
            payload.find({
              collection: 'appointments',
              where: {
                and: [
                  { barber: { in: targetBarberIds } },
                  { status: { in: ['pending', 'confirmed', 'completed'] } },
                  { startTime: { less_than: monthEndIso } },
                  { endTime: { greater_than: monthStartIso } },
                ],
              },
              limit: 2000,
              depth: 0,
              overrideAccess: true,
            }),
            payload.find({
              collection: 'blocked-slots',
              where: {
                and: [
                  { barber: { in: targetBarberIds } },
                  { startTime: { less_than: monthEndIso } },
                  { endTime: { greater_than: monthStartIso } },
                ],
              },
              limit: 1000,
              depth: 0,
              overrideAccess: true,
            }),
          ])

    const effectiveMap = await getEffectiveWorkHoursMap(payload, barbersRes.docs, monthDates)
    const bufferMsByBarber = new Map(
      barbersRes.docs.map((b) => [b.id, Math.max(0, b.bufferMinutes ?? 0) * 60_000]),
    )

    const days: Record<string, { occupancyPercent: number; isWorkingDay: boolean }> = {}

    for (const dayStr of monthDates) {
      let capacityMinutes = 0
      let bookedMinutes = 0

      for (const barber of barbersRes.docs) {
        const wh = effectiveMap.get(scheduleKey(barber.id, dayStr))
        if (!wh?.isWorking || !wh.startTime || !wh.endTime) continue

        const workStartMs = kyivDateTimeToUtc(dayStr, wh.startTime).getTime()
        const workEndMs = kyivDateTimeToUtc(dayStr, wh.endTime).getTime()
        if (workEndMs <= workStartMs) continue

        let barberCap = (workEndMs - workStartMs) / 60_000

        for (const blk of blockedRes.docs) {
          if (extractRelationshipId(blk.barber) !== barber.id) continue
          const bStart = Math.max(new Date(blk.startTime).getTime(), workStartMs)
          const bEnd = Math.min(new Date(blk.endTime).getTime(), workEndMs)
          if (bEnd > bStart) {
            barberCap -= (bEnd - bStart) / 60_000
          }
        }

        const effectiveCap = Math.max(0, barberCap)
        capacityMinutes += effectiveCap

        const bufferMs = bufferMsByBarber.get(barber.id) ?? 0
        let barberBooked = 0
        for (const appt of appointmentsRes.docs) {
          if (extractRelationshipId(appt.barber) !== barber.id) continue
          const aStart = Math.max(new Date(appt.startTime).getTime(), workStartMs)
          const aEnd = Math.min(new Date(appt.endTime).getTime() + bufferMs, workEndMs)
          if (aEnd > aStart) {
            barberBooked += (aEnd - aStart) / 60_000
          }
        }
        bookedMinutes += Math.min(effectiveCap, barberBooked)
      }

      const isWorkingDay = capacityMinutes > 0
      const occupancyPercent = isWorkingDay
        ? Math.min(100, Math.round((bookedMinutes / capacityMinutes) * 100))
        : 0

      days[dayStr] = { occupancyPercent, isWorkingDay }
    }

    return NextResponse.json({
      mode: 'month',
      month: monthPrefix,
      days,
    })
  }

  let rangeFrom = date
  let rangeTo = date

  if (mode === 'range') {
    const fromParam = searchParams.get('from') || date
    const toParam = searchParams.get('to') || fromParam
    if (!isValidDateString(fromParam) || !isValidDateString(toParam)) {
      return NextResponse.json(
        { error: 'Параметри from та to мають бути у форматі YYYY-MM-DD.' },
        { status: 400 },
      )
    }
    if (fromParam > toParam) {
      return NextResponse.json(
        { error: 'Дата "З" не може бути пізнішою за дату "По".' },
        { status: 400 },
      )
    }
    const [fy, fm, fd] = fromParam.split('-').map(Number)
    const [ty, tm, td] = toParam.split('-').map(Number)
    const spanDays =
      Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000) + 1
    if (spanDays > 31) {
      return NextResponse.json(
        { error: 'Максимальний період для перегляду — 31 день.' },
        { status: 400 },
      )
    }
    rangeFrom = fromParam
    rangeTo = toParam
  }

  const weekDays = getWeekDays(date)
  const rangeStartUtc =
    mode === 'week'
      ? getKyivDayRangeUtc(weekDays[0]).dayStartUtc
      : mode === 'range'
        ? getKyivDayRangeUtc(rangeFrom).dayStartUtc
        : getKyivDayRangeUtc(date).dayStartUtc
  const rangeEndUtc =
    mode === 'week'
      ? getKyivDayRangeUtc(weekDays[6]).dayEndUtc
      : mode === 'range'
        ? getKyivDayRangeUtc(rangeTo).dayEndUtc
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
        .flatMap((a) => extractAppointmentServiceIds(a))
        .filter((id) => !serviceById.has(id)),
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

  const clientIds = Array.from(
    new Set(
      appointmentsRes.docs
        .map((a) => extractRelationshipId(a.client))
        .filter((id): id is number => id !== null),
    ),
  )

  const clientById = new Map<
    number,
    { notes: string; visitsCount: number; noShowCount: number }
  >()

  if (clientIds.length > 0) {
    const clientsRes = await payload.find({
      collection: 'clients',
      where: { id: { in: clientIds } },
      limit: clientIds.length,
      depth: 0,
      overrideAccess: true,
    })
    for (const c of clientsRes.docs) {
      clientById.set(c.id, {
        notes: c.notes ?? '',
        visitsCount: c.visitsCount ?? 0,
        noShowCount: c.noShowCount ?? 0,
      })
    }
  }

  let totalActive = 0
  let confirmedCount = 0
  let pendingCount = 0
  let expectedRevenue = 0

  const appointments = appointmentsRes.docs.map((appt) => {
    const serviceIds = extractAppointmentServiceIds(appt)
    const barberId = extractRelationshipId(appt.barber) ?? 0
    const apptServices = serviceIds
      .map((id) => serviceById.get(id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
    const apptBarber = barbersRes.docs.find((b) => b.id === barberId) ?? null
    const { totalDuration: resolvedDuration, totalPrice: fallbackPrice } =
      resolveServicesTotals(apptServices, apptBarber)
    const totalDuration = resolvedDuration || 60
    const serviceTitles = apptServices.map((s) => s.title)
    const snapshotPrice = typeof appt.price === 'number' ? appt.price : fallbackPrice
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

    const clientId = extractRelationshipId(appt.client)
    const crmClient = clientId ? clientById.get(clientId) : undefined
    const visitsCount = crmClient?.visitsCount ?? 0
    const noShowCount = crmClient?.noShowCount ?? 0
    const isNewClient = visitsCount <= 1 && noShowCount === 0

    return {
      id: appt.id,
      barberId,
      serviceId: serviceIds[0] ?? 0,
      serviceIds,
      serviceTitles,
      serviceTitle: serviceTitles.length > 0 ? serviceTitles.join(' + ') : 'Послуга',
      servicePrice: snapshotPrice,
      serviceDuration: totalDuration,
      startTime: appt.startTime,
      endTime: appt.endTime,
      localDate,
      localStartTime: formatKyivTime(startDate),
      localEndTime: formatKyivTime(endDate),
      clientId,
      clientName: appt.clientName,
      clientPhone: isOwnOrAdmin ? appt.clientPhone : '',
      clientTelegram: isOwnOrAdmin ? (appt.clientTelegram ?? null) : null,
      clientNotes: crmClient?.notes ?? '',
      clientVisitsCount: visitsCount,
      clientNoShowCount: noShowCount,
      isNewClient,
      notes: isOwnOrAdmin ? (appt.notes ?? null) : null,
      color: appt.color ?? 'default',
      status: appt.status,
      canEdit: isOwnOrAdmin,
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

  const targetDates = mode === 'week' ? weekDays : [date]
  const effectiveMap = await getEffectiveWorkHoursMap(payload, barbersRes.docs, targetDates)

  const barbers = barbersRes.docs.map((b) => {
    const schedulesByDate: Record<string, EffectiveWorkHours> = {}
    for (const d of targetDates) {
      const eff = effectiveMap.get(scheduleKey(b.id, d))
      if (eff) schedulesByDate[d] = eff
    }
    const gradeInfo = resolveBarberGradeInfo(b.grade as number | { id: number; name: string } | null)
    return {
      id: b.id,
      name: b.name,
      grade: gradeInfo,
      gradeId: gradeInfo?.id ?? extractRelationshipId(b.grade),
      gradeName: gradeInfo?.name ?? 'Барбер',
      bufferMinutes: b.bufferMinutes ?? 0,
      photoUrl: getMediaUrl(b.photo),
      workingHours: b.workingHours ?? [],
      schedulesByDate,
    }
  })

  const services = servicesRes.docs.map((s) => ({
    id: s.id,
    title: s.title,
    durationMinutes: s.durationMinutes,
    price: s.price,
    gradeOverrides: (s.gradeOverrides ?? []).map((row) => ({
      gradeId: extractRelationshipId(row.grade),
      price: row.price ?? null,
      durationMinutes: row.durationMinutes ?? null,
    })),
    barberOverrides: (s.barberOverrides ?? []).map((row) => ({
      barberId: extractRelationshipId(row.barber),
      price: row.price ?? null,
      durationMinutes: row.durationMinutes ?? null,
    })),
    barberIds: (s.barbers ?? [])
      .map((b) => extractRelationshipId(b))
      .filter((id): id is number => id !== null),
  }))

  return NextResponse.json({
    mode,
    date,
    from: rangeFrom,
    to: rangeTo,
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
      serviceIds?: unknown
      clientId?: unknown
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

  const rawServiceIds = Array.isArray(body.serviceIds)
    ? body.serviceIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)
    : Number.isInteger(Number(body.serviceId)) && Number(body.serviceId) > 0
      ? [Number(body.serviceId)]
      : []
  const serviceIds = Array.from(new Set(rawServiceIds))
  const clientId =
    Number.isInteger(Number(body.clientId)) && Number(body.clientId) > 0
      ? Number(body.clientId)
      : undefined
  const clientName = typeof body.clientName === 'string' ? body.clientName.trim() : ''
  const rawPhone = typeof body.clientPhone === 'string' ? body.clientPhone.trim() : ''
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

  if (serviceIds.length === 0) {
    return NextResponse.json({ error: 'Оберіть хоча б одну послугу.' }, { status: 400 })
  }
  if (clientName.length < 2) {
    return NextResponse.json({ error: "Вкажіть ім'я клієнта." }, { status: 400 })
  }
  if (!isValidPhone(rawPhone)) {
    return NextResponse.json({ error: 'Невірний формат телефону.' }, { status: 400 })
  }
  const clientPhone = normalizePhone(rawPhone)

  const startUtc = kyivDateTimeToUtc(date, startTime).toISOString()

  try {
    const created = await payload.create({
      collection: 'appointments',
      overrideAccess: true,
      user,
      data: {
        barber: barberId,
        services: serviceIds,
        service: serviceIds[0],
        ...(clientId ? { client: clientId } : {}),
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
    serviceIds?: unknown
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

  if (Array.isArray(body.serviceIds) && body.serviceIds.length > 0) {
    const sIds = Array.from(
      new Set(body.serviceIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)),
    )
    if (sIds.length > 0) {
      updateData.services = sIds
      updateData.service = sIds[0]
    }
  }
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
