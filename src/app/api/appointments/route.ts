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
import { resolveServicePrice } from '@/lib/pricing'
import type { Barber } from '@/payload-types'

const APPOINTMENTS_PARAMS = {
  params: Promise.resolve({ slug: ['appointments'] }),
}

export const GET = (request: Request) => REST_GET(configPromise)(request, APPOINTMENTS_PARAMS)
export const DELETE = (request: Request) => REST_DELETE(configPromise)(request, APPOINTMENTS_PARAMS)
export const PATCH = (request: Request) => REST_PATCH(configPromise)(request, APPOINTMENTS_PARAMS)
export const PUT = (request: Request) => REST_PUT(configPromise)(request, APPOINTMENTS_PARAMS)
export const OPTIONS = (request: Request) => REST_OPTIONS(configPromise)(request, APPOINTMENTS_PARAMS)

const PHONE_REGEX = /^\+?[\d\s()-]{9,20}$/

type PublicBookingBody = {
  serviceId?: unknown
  barberId?: unknown
  startTime?: unknown
  clientName?: unknown
  clientPhone?: unknown
  clientTelegram?: unknown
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

  const serviceId =
    typeof body.serviceId === 'number' && Number.isInteger(body.serviceId)
      ? body.serviceId
      : typeof body.serviceId === 'string' && /^\d+$/.test(body.serviceId)
        ? Number(body.serviceId)
        : null

  const isAnyBarber = body.barberId === undefined || body.barberId === null || body.barberId === 'any'
  const requestedBarberId = isAnyBarber
    ? null
    : typeof body.barberId === 'number' && Number.isInteger(body.barberId)
      ? body.barberId
      : typeof body.barberId === 'string' && /^\d+$/.test(body.barberId)
        ? Number(body.barberId)
        : NaN

  if (!serviceId || serviceId <= 0) {
    return NextResponse.json({ error: 'Вкажіть коректний serviceId.' }, { status: 400 })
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

  const clientPhone = typeof body.clientPhone === 'string' ? body.clientPhone.trim() : ''
  if (!PHONE_REGEX.test(clientPhone)) {
    return NextResponse.json(
      { error: 'Невірний формат телефону (наприклад, +380 67 123 45 67).' },
      { status: 400 },
    )
  }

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

  const service = await payload
    .findByID({
      collection: 'services',
      id: serviceId,
      depth: 0,
      overrideAccess: true,
    })
    .catch(() => null)

  if (!service || !service.isActive) {
    return NextResponse.json({ error: 'Послугу не знайдено або вона неактивна.' }, { status: 404 })
  }

  const minAllowedStartMs = Date.now() + MIN_LEAD_TIME_MINUTES * 60_000
  if (startDate.getTime() < minAllowedStartMs) {
    return NextResponse.json(
      { error: 'Запис можливий щонайменше за 30 хвилин до початку.' },
      { status: 400 },
    )
  }

  const endDate = new Date(startDate.getTime() + service.durationMinutes * 60_000)
  const assignedBarberIds = (service.barbers ?? [])
    .map((b) => extractRelationshipId(b))
    .filter((id): id is number => id !== null)

  if (requestedBarberId !== null && !assignedBarberIds.includes(requestedBarberId)) {
    return NextResponse.json(
      { error: 'Обраний барбер не надає цю послугу.' },
      { status: 400 },
    )
  }

  const targetBarberIds = requestedBarberId !== null ? [requestedBarberId] : assignedBarberIds
  if (targetBarberIds.length === 0) {
    return NextResponse.json(
      { error: 'Для цієї послуги наразі немає доступних барберів.' },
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

  const workingCandidates = barbersResult.docs.filter((barber) =>
    isWithinBarberWorkingHours(barber.workingHours, startDate, endDate),
  )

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
    const endMs = endDate.getTime()
    const busyBarberIds = new Set<number>()
    const dayCountByBarber = new Map<number, number>(candidateIds.map((id) => [id, 0]))

    for (const appt of dayAppointments.docs) {
      const bId = extractRelationshipId(appt.barber)
      if (bId === null) continue
      dayCountByBarber.set(bId, (dayCountByBarber.get(bId) ?? 0) + 1)
      if (
        intervalsOverlap(
          startMs,
          endMs,
          new Date(appt.startTime).getTime(),
          new Date(appt.endTime).getTime(),
        )
      ) {
        busyBarberIds.add(bId)
      }
    }

    for (const blocked of dayBlocked.docs) {
      const bId = extractRelationshipId(blocked.barber)
      if (bId === null) continue
      if (
        intervalsOverlap(
          startMs,
          endMs,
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
          service: service.id,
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
          : resolveServicePrice(service, candidate)

      return NextResponse.json(
        {
          appointment: {
            id: created.id,
            status: created.status,
            price: resolvedPrice,
            startTime: created.startTime,
            endTime: created.endTime,
            service: {
              id: service.id,
              title: service.title,
              durationMinutes: service.durationMinutes,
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
