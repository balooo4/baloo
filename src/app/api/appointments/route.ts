import configPromise from '@payload-config'
import {
  REST_DELETE,
  REST_GET,
  REST_OPTIONS,
  REST_PATCH,
  REST_POST,
  REST_PUT,
} from '@payloadcms/next/routes'
import { NextResponse } from 'next/server'
import { APIError, getPayload } from 'payload'

import {
  getKyivDateString,
  getKyivDayRangeUtc,
  intervalsOverlap,
  MIN_LEAD_TIME_MINUTES,
} from '@/lib/availability'
import { extractRelationshipId, isWithinBarberWorkingHours } from '@/lib/booking'
import { isValidPhone, normalizePhone } from '@/lib/phone'
import { resolveServicesTotals } from '@/lib/pricing'
import {
  getEffectiveWorkHoursMap,
  scheduleKey,
  toWorkingHoursForDate,
} from '@/lib/work-schedule'
import type { Barber } from '@/payload-types'

const APPOINTMENTS_PARAMS = {
  params: Promise.resolve({ slug: ['appointments'] }),
}

export const GET = (request: Request) => REST_GET(configPromise)(request, APPOINTMENTS_PARAMS)
export const DELETE = (request: Request) => REST_DELETE(configPromise)(request, APPOINTMENTS_PARAMS)
export const PATCH = (request: Request) => REST_PATCH(configPromise)(request, APPOINTMENTS_PARAMS)
export const PUT = (request: Request) => REST_PUT(configPromise)(request, APPOINTMENTS_PARAMS)
export const OPTIONS = (request: Request) => REST_OPTIONS(configPromise)(request, APPOINTMENTS_PARAMS)

type PublicBookingBody = {
  serviceId?: unknown
  serviceIds?: unknown
  barberId?: unknown
  startTime?: unknown
  clientName?: unknown
  clientPhone?: unknown
  clientTelegram?: unknown
}

function parseBodyServiceIds(body: PublicBookingBody): number[] {
  if (Array.isArray(body.serviceIds) && body.serviceIds.length > 0) {
    const ids = body.serviceIds
      .map((v) =>
        typeof v === 'number' && Number.isInteger(v)
          ? v
          : typeof v === 'string' && /^\d+$/.test(v)
            ? Number(v)
            : 0,
      )
      .filter((n) => n > 0)
    return Array.from(new Set(ids))
  }
  if (typeof body.serviceId === 'number' && Number.isInteger(body.serviceId) && body.serviceId > 0) {
    return [body.serviceId]
  }
  if (typeof body.serviceId === 'string' && /^\d+$/.test(body.serviceId)) {
    return [Number(body.serviceId)]
  }
  return []
}

export async function POST(request: Request) {
  const contentType = request.headers.get('content-type') ?? ''

  // Preserve Payload Admin UI document creation on /api/appointments.
  if (contentType.includes('multipart/form-data')) {
    const payload = await getPayload({ config: configPromise })
    const { user } = await payload.auth({ headers: request.headers })
    if (user) {
      return REST_POST(configPromise)(request, APPOINTMENTS_PARAMS)
    }
    return NextResponse.json({ error: 'Доступ заборонено.' }, { status: 403 })
  }

  let body: PublicBookingBody
  try {
    body = (await request.json()) as PublicBookingBody
  } catch {
    return NextResponse.json({ error: 'Некоректний JSON у тілі запиту.' }, { status: 400 })
  }

  const serviceIds = parseBodyServiceIds(body)

  const isAnyBarber = body.barberId === undefined || body.barberId === null || body.barberId === 'any'
  const requestedBarberId = isAnyBarber
    ? null
    : typeof body.barberId === 'number' && Number.isInteger(body.barberId)
      ? body.barberId
      : typeof body.barberId === 'string' && /^\d+$/.test(body.barberId)
        ? Number(body.barberId)
        : NaN

  if (serviceIds.length === 0) {
    return NextResponse.json({ error: 'Оберіть хоча б одну послугу.' }, { status: 400 })
  }

  if (requestedBarberId !== null && (Number.isNaN(requestedBarberId) || requestedBarberId <= 0)) {
    return NextResponse.json(
      { error: 'Параметр barberId має бути числом або "any".' },
      { status: 400 },
    )
  }

  if (typeof body.startTime !== 'string' || !body.startTime.trim()) {
    return NextResponse.json({ error: 'Вкажіть час початку (startTime).' }, { status: 400 })
  }

  const startDate = new Date(body.startTime)
  if (Number.isNaN(startDate.getTime())) {
    return NextResponse.json({ error: 'Некоректний формат startTime.' }, { status: 400 })
  }

  const clientName = typeof body.clientName === 'string' ? body.clientName.trim() : ''
  if (clientName.length < 2 || clientName.length > 120) {
    return NextResponse.json({ error: "Вкажіть коректне ім'я клієнта." }, { status: 400 })
  }

  const rawPhone = typeof body.clientPhone === 'string' ? body.clientPhone.trim() : ''
  if (!isValidPhone(rawPhone)) {
    return NextResponse.json(
      { error: 'Невірний формат телефону (наприклад, +380 67 123 45 67).' },
      { status: 400 },
    )
  }
  const clientPhone = normalizePhone(rawPhone)

  const clientTelegram =
    typeof body.clientTelegram === 'string' && body.clientTelegram.trim().length > 0
      ? body.clientTelegram.trim()
      : undefined

  const payload = await getPayload({ config: configPromise })

  const settings = await payload.findGlobal({
    slug: 'site-settings',
    overrideAccess: true,
  })

  if (!settings.bookingEnabled) {
    return NextResponse.json(
      { error: 'Онлайн-запис тимчасово вимкнено.' },
      { status: 403 },
    )
  }

  const servicesResult = await payload.find({
    collection: 'services',
    where: { id: { in: serviceIds } },
    limit: serviceIds.length,
    depth: 0,
    overrideAccess: true,
  })

  const svcMap = new Map(servicesResult.docs.map((s) => [s.id, s]))
  const selectedServices = serviceIds
    .map((id) => svcMap.get(id))
    .filter((s): s is NonNullable<typeof s> => Boolean(s))

  if (selectedServices.length !== serviceIds.length || selectedServices.some((s) => !s.isActive)) {
    return NextResponse.json(
      { error: 'Обрану послугу не знайдено або вона неактивна.' },
      { status: 404 },
    )
  }

  const minAllowedStartMs = Date.now() + MIN_LEAD_TIME_MINUTES * 60_000
  if (startDate.getTime() < minAllowedStartMs) {
    return NextResponse.json(
      { error: 'Запис можливий щонайменше за 30 хвилин до початку.' },
      { status: 400 },
    )
  }

  const totalDuration = selectedServices.reduce((sum, s) => sum + s.durationMinutes, 0)
  const endDate = new Date(startDate.getTime() + totalDuration * 60_000)

  let assignedBarberIds = (selectedServices[0].barbers ?? [])
    .map((b) => extractRelationshipId(b))
    .filter((id): id is number => id !== null)

  for (const svc of selectedServices.slice(1)) {
    const svcBarbers = new Set(
      (svc.barbers ?? [])
        .map((b) => extractRelationshipId(b))
        .filter((id): id is number => id !== null),
    )
    assignedBarberIds = assignedBarberIds.filter((id) => svcBarbers.has(id))
  }

  if (requestedBarberId !== null && !assignedBarberIds.includes(requestedBarberId)) {
    return NextResponse.json(
      { error: 'Обраний барбер не надає всі вибрані послуги.' },
      { status: 400 },
    )
  }

  const targetBarberIds = requestedBarberId !== null ? [requestedBarberId] : assignedBarberIds
  if (targetBarberIds.length === 0) {
    return NextResponse.json(
      { error: 'Для вибраних послуг наразі немає доступних барберів.' },
      { status: 409 },
    )
  }

  const barbersResult = await payload.find({
    collection: 'barbers',
    where: {
      and: [{ id: { in: targetBarberIds } }, { isActive: { equals: true } }],
    },
    limit: targetBarberIds.length,
    depth: 0,
    overrideAccess: true,
  })

  if (requestedBarberId !== null && barbersResult.docs.length === 0) {
    return NextResponse.json({ error: 'Барбера не знайдено або він неактивний.' }, { status: 404 })
  }

  const kyivDate = getKyivDateString(startDate)
  const effectiveHoursMap = await getEffectiveWorkHoursMap(payload, barbersResult.docs, [kyivDate])

  const workingCandidates = barbersResult.docs.filter((barber) => {
    const effective = effectiveHoursMap.get(scheduleKey(barber.id, kyivDate))
    const { totalDuration: barberDuration } = resolveServicesTotals(selectedServices, barber)
    const barberEndDate = new Date(startDate.getTime() + barberDuration * 60_000)
    return isWithinBarberWorkingHours(
      effective ? toWorkingHoursForDate(kyivDate, effective) : barber.workingHours,
      startDate,
      barberEndDate,
    )
  })

  if (workingCandidates.length === 0) {
    const message =
      requestedBarberId !== null
        ? 'Барбер не працює у вибраний час.'
        : 'На цей час немає вільних барберів. Оберіть інший слот.'
    return NextResponse.json({ error: message }, { status: requestedBarberId !== null ? 400 : 409 })
  }

  let orderedCandidates: Barber[] = workingCandidates

  if (requestedBarberId === null && workingCandidates.length > 1) {
    const kyivDate = getKyivDateString(startDate)
    const { dayStartUtc, dayEndUtc } = getKyivDayRangeUtc(kyivDate)
    const candidateIds = workingCandidates.map((b) => b.id)

    const [dayAppointments, dayBlocked] = await Promise.all([
      payload.find({
        collection: 'appointments',
        where: {
          and: [
            { barber: { in: candidateIds } },
            { status: { in: ['pending', 'confirmed'] } },
            { startTime: { less_than: dayEndUtc.toISOString() } },
            { endTime: { greater_than: dayStartUtc.toISOString() } },
          ],
        },
        limit: 500,
        depth: 0,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'blocked-slots',
        where: {
          and: [
            { barber: { in: candidateIds } },
            { startTime: { less_than: dayEndUtc.toISOString() } },
            { endTime: { greater_than: dayStartUtc.toISOString() } },
          ],
        },
        limit: 500,
        depth: 0,
        overrideAccess: true,
      }),
    ])

    const startMs = startDate.getTime()
    const bufferMsByBarber = new Map<number, number>(
      workingCandidates.map((b) => [b.id, Math.max(0, b.bufferMinutes ?? 0) * 60_000]),
    )
    const endMsByBarber = new Map<number, number>(
      workingCandidates.map((b) => [
        b.id,
        startMs + resolveServicesTotals(selectedServices, b).totalDuration * 60_000,
      ]),
    )
    const busyBarberIds = new Set<number>()
    const dayCountByBarber = new Map<number, number>(candidateIds.map((id) => [id, 0]))

    for (const appt of dayAppointments.docs) {
      const bId = extractRelationshipId(appt.barber)
      if (bId === null) continue
      dayCountByBarber.set(bId, (dayCountByBarber.get(bId) ?? 0) + 1)
      const candidateEndMs = endMsByBarber.get(bId) ?? endDate.getTime()
      const bufferMs = bufferMsByBarber.get(bId) ?? 0
      if (
        intervalsOverlap(
          startMs,
          candidateEndMs,
          new Date(appt.startTime).getTime(),
          new Date(appt.endTime).getTime() + bufferMs,
        )
      ) {
        busyBarberIds.add(bId)
      }
    }

    for (const blocked of dayBlocked.docs) {
      const bId = extractRelationshipId(blocked.barber)
      if (bId === null) continue
      const candidateEndMs = endMsByBarber.get(bId) ?? endDate.getTime()
      if (
        intervalsOverlap(
          startMs,
          candidateEndMs,
          new Date(blocked.startTime).getTime(),
          new Date(blocked.endTime).getTime(),
        )
      ) {
        busyBarberIds.add(bId)
      }
    }

    orderedCandidates = workingCandidates
      .filter((b) => !busyBarberIds.has(b.id))
      .sort((a, b) => {
        const diff = (dayCountByBarber.get(a.id) ?? 0) - (dayCountByBarber.get(b.id) ?? 0)
        return diff !== 0 ? diff : a.id - b.id
      })

    if (orderedCandidates.length === 0) {
      return NextResponse.json(
        { error: 'На цей час немає вільних барберів. Оберіть інший слот.' },
        { status: 409 },
      )
    }
  }

  let lastConflictMessage = 'Цей час уже зайнятий. Оберіть інший слот.'

  for (const candidate of orderedCandidates) {
    try {
      const created = await payload.create({
        collection: 'appointments',
        overrideAccess: true,
        data: {
          services: serviceIds,
          service: serviceIds[0],
          barber: candidate.id,
          startTime: startDate.toISOString(),
          endTime: endDate.toISOString(),
          clientName,
          clientPhone,
          ...(clientTelegram ? { clientTelegram } : {}),
          status: 'pending',
        },
      })

      const resolvedPrice =
        typeof created.price === 'number'
          ? created.price
          : resolveServicesTotals(selectedServices, candidate).totalPrice

      const combinedTitle = selectedServices.map((s) => s.title).join(' + ')

      return NextResponse.json(
        {
          appointment: {
            id: created.id,
            status: created.status,
            price: resolvedPrice,
            startTime: created.startTime,
            endTime: created.endTime,
            services: selectedServices.map((s) => ({
              id: s.id,
              title: s.title,
              durationMinutes: s.durationMinutes,
            })),
            service: {
              id: selectedServices[0].id,
              title: combinedTitle,
              durationMinutes: totalDuration,
              price: resolvedPrice,
            },
            barber: {
              id: candidate.id,
              name: candidate.name,
            },
          },
        },
        { status: 201 },
      )
    } catch (err) {
      if (err instanceof APIError && err.status === 409) {
        lastConflictMessage = err.message
        continue
      }
      if (err instanceof APIError) {
        return NextResponse.json({ error: err.message }, { status: err.status })
      }
      throw err
    }
  }

  return NextResponse.json({ error: lastConflictMessage }, { status: 409 })
}
