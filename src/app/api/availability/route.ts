import configPromise from '@payload-config'
import { NextResponse } from 'next/server'
import { getPayload } from 'payload'

import {
  calculateAvailableSlots,
  getKyivDayRangeUtc,
  isValidDateString,
  mergeBarberSlots,
  SHOP_TIMEZONE,
  type BusyInterval,
} from '@/lib/availability'
import { extractRelationshipId } from '@/lib/booking'
import { formatServicePriceRange, resolveServicePrice } from '@/lib/pricing'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const serviceIdRaw = searchParams.get('serviceId')
  const date = searchParams.get('date')
  const barberIdRaw = searchParams.get('barberId')

  if (!serviceIdRaw || !/^\d+$/.test(serviceIdRaw)) {
    return NextResponse.json(
      { error: 'Параметр serviceId є обовʼязковим і має бути числом.' },
      { status: 400 },
    )
  }

  if (!date || !isValidDateString(date)) {
    return NextResponse.json(
      { error: 'Параметр date є обовʼязковим у форматі YYYY-MM-DD.' },
      { status: 400 },
    )
  }

  const isSpecificBarber = Boolean(barberIdRaw && barberIdRaw !== 'any')
  if (isSpecificBarber && !/^\d+$/.test(barberIdRaw!)) {
    return NextResponse.json(
      { error: 'Параметр barberId має бути числом або "any".' },
      { status: 400 },
    )
  }

  const serviceId = Number(serviceIdRaw)
  const requestedBarberId = isSpecificBarber ? Number(barberIdRaw) : null

  const payload = await getPayload({ config: configPromise })

  const service = await payload
    .findByID({
      collection: 'services',
      id: serviceId,
      depth: 0,
      overrideAccess: true,
    })
    .catch(() => null)

  if (!service || !service.isActive) {
    return NextResponse.json({ error: 'Послугу не знайдено.' }, { status: 404 })
  }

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
    return NextResponse.json({
      date,
      timezone: SHOP_TIMEZONE,
      service: {
        id: service.id,
        title: service.title,
        durationMinutes: service.durationMinutes,
        price: service.price,
      },
      slots: [],
    })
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

  const eligibleBarbers = barbersResult.docs
  const eligibleIds = eligibleBarbers.map((b) => b.id)

  if (eligibleIds.length === 0) {
    return NextResponse.json({
      date,
      timezone: SHOP_TIMEZONE,
      service: {
        id: service.id,
        title: service.title,
        durationMinutes: service.durationMinutes,
        price: service.price,
      },
      slots: [],
    })
  }

  const { dayStartUtc, dayEndUtc } = getKyivDayRangeUtc(date)
  const dayStartIso = dayStartUtc.toISOString()
  const dayEndIso = dayEndUtc.toISOString()

  const [appointmentsResult, blockedResult] = await Promise.all([
    payload.find({
      collection: 'appointments',
      where: {
        and: [
          { barber: { in: eligibleIds } },
          { status: { in: ['pending', 'confirmed'] } },
          { startTime: { less_than: dayEndIso } },
          { endTime: { greater_than: dayStartIso } },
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
          { barber: { in: eligibleIds } },
          { startTime: { less_than: dayEndIso } },
          { endTime: { greater_than: dayStartIso } },
        ],
      },
      limit: 500,
      depth: 0,
      overrideAccess: true,
    }),
  ])

  const busyByBarber = new Map<number, BusyInterval[]>()
  for (const id of eligibleIds) {
    busyByBarber.set(id, [])
  }

  for (const appt of appointmentsResult.docs) {
    const bId = extractRelationshipId(appt.barber)
    if (bId !== null) {
      busyByBarber.get(bId)?.push({
        startTime: appt.startTime,
        endTime: appt.endTime,
        kind: 'appointment',
        status: appt.status,
      })
    }
  }

  for (const blocked of blockedResult.docs) {
    const bId = extractRelationshipId(blocked.barber)
    if (bId !== null) {
      busyByBarber.get(bId)?.push({
        startTime: blocked.startTime,
        endTime: blocked.endTime,
        kind: 'blocked',
      })
    }
  }

  const now = new Date()
  const perBarberSlots = eligibleBarbers.map((barber) => ({
    barberId: barber.id,
    slots: calculateAvailableSlots({
      date,
      durationMinutes: service.durationMinutes,
      workingHours: barber.workingHours,
      busyIntervals: busyByBarber.get(barber.id) ?? [],
      now,
    }),
  }))

  const slots = mergeBarberSlots(perBarberSlots)
  const barberPrices = Object.fromEntries(
    eligibleBarbers.map((b) => [b.id, resolveServicePrice(service, b)]),
  )

  return NextResponse.json({
    date,
    timezone: SHOP_TIMEZONE,
    service: {
      id: service.id,
      title: service.title,
      durationMinutes: service.durationMinutes,
      price: service.price,
      priceRange: formatServicePriceRange(service, eligibleBarbers),
      barberPrices,
    },
    slots,
  })
}
