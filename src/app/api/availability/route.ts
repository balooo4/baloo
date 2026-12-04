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
import {
  formatServicesDurationRange,
  formatServicesPriceRange,
  resolveServicesTotals,
} from '@/lib/pricing'
import {
  getEffectiveWorkHoursMap,
  scheduleKey,
  toWorkingHoursForDate,
} from '@/lib/work-schedule'

function parseServiceIds(searchParams: URLSearchParams): number[] {
  const multi = searchParams.getAll('serviceIds')
  const rawTokens =
    multi.length > 0
      ? multi.flatMap((v) => v.split(','))
      : searchParams.get('serviceId')
        ? [searchParams.get('serviceId')!]
        : []

  const ids = rawTokens
    .map((t) => t.trim())
    .filter((t) => /^\d+$/.test(t))
    .map(Number)
    .filter((n) => n > 0)

  return Array.from(new Set(ids))
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const serviceIds = parseServiceIds(searchParams)
  const date = searchParams.get('date')
  const barberIdRaw = searchParams.get('barberId')

  if (serviceIds.length === 0) {
    return NextResponse.json(
      { error: 'Оберіть хоча б одну послугу (serviceIds або serviceId).' },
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

  const requestedBarberId = isSpecificBarber ? Number(barberIdRaw) : null
  const payload = await getPayload({ config: configPromise })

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
    return NextResponse.json({ error: 'Послугу не знайдено.' }, { status: 404 })
  }

  const totalDuration = selectedServices.reduce((sum, s) => sum + s.durationMinutes, 0)

  // Intersection of barbers assigned to ALL selected services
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

  const servicesSummary = selectedServices.map((s) => ({
    id: s.id,
    title: s.title,
    durationMinutes: s.durationMinutes,
    price: s.price,
  }))

  if (targetBarberIds.length === 0) {
    return NextResponse.json({
      date,
      timezone: SHOP_TIMEZONE,
      totalDuration,
      services: servicesSummary,
      service: servicesSummary[0],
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
      totalDuration,
      services: servicesSummary,
      service: servicesSummary[0],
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

  const effectiveHoursMap = await getEffectiveWorkHoursMap(payload, eligibleBarbers, [date])

  const now = new Date()
  const perBarberSlots = eligibleBarbers.map((barber) => {
    const effective = effectiveHoursMap.get(scheduleKey(barber.id, date))
    const { totalDuration: barberDuration } = resolveServicesTotals(selectedServices, barber)
    return {
      barberId: barber.id,
      slots: calculateAvailableSlots({
        date,
        durationMinutes: barberDuration,
        workingHours: effective ? toWorkingHoursForDate(date, effective) : barber.workingHours,
        busyIntervals: busyByBarber.get(barber.id) ?? [],
        bufferMinutes: barber.bufferMinutes ?? 0,
        now,
      }),
    }
  })

  const slots = mergeBarberSlots(perBarberSlots)
  const barberPrices = Object.fromEntries(
    eligibleBarbers.map((b) => [b.id, resolveServicesTotals(selectedServices, b).totalPrice]),
  )
  const barberDurations = Object.fromEntries(
    eligibleBarbers.map((b) => [b.id, resolveServicesTotals(selectedServices, b).totalDuration]),
  )
  const durationRange = formatServicesDurationRange(selectedServices, eligibleBarbers)

  return NextResponse.json({
    date,
    timezone: SHOP_TIMEZONE,
    totalDuration,
    durationRange,
    barberDurations,
    services: servicesSummary,
    service: {
      ...servicesSummary[0],
      durationMinutes: totalDuration,
      durationRange,
      priceRange: formatServicesPriceRange(selectedServices, eligibleBarbers),
      barberPrices,
      barberDurations,
    },
    priceRange: formatServicesPriceRange(selectedServices, eligibleBarbers),
    barberPrices,
    slots,
  })
}
