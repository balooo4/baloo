import configPromise from '@payload-config'
import { NextResponse } from 'next/server'
import { getPayload, type Payload } from 'payload'

import { isAdminUser } from '@/access'
import {
  formatKyivTime,
  getKyivDateString,
  getKyivDayRangeUtc,
  isValidDateString,
  kyivDateTimeToUtc,
} from '@/lib/availability'
import { extractRelationshipId } from '@/lib/booking'
import { getMediaUrl } from '@/lib/storefront'
import {
  type BulkSchedulePattern,
  computeBarberPeriodSummary,
  type EffectiveWorkHours,
  generateBulkScheduleEntries,
  getEffectiveWorkHoursMap,
  resolveEffectiveWorkHours,
  scheduleKey,
  shiftDateString,
  type WorkDayType,
} from '@/lib/work-schedule'
import { TIME_REGEX, timeToMinutes } from '@/utilities/time'

type ConflictItem = {
  date: string
  startTime: string
  endTime: string
  clientName: string
}

async function getActor(request: Request) {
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

async function findConflictingAppointments(
  payload: Payload,
  barberId: number,
  entries: Array<{ date: string; isWorking: boolean; startTime?: string | null; endTime?: string | null }>,
): Promise<ConflictItem[]> {
  if (entries.length === 0) return []
  const sortedDates = [...entries.map((e) => e.date)].sort()
  const rangeStartIso = getKyivDayRangeUtc(sortedDates[0]).dayStartUtc.toISOString()
  const rangeEndIso = getKyivDayRangeUtc(sortedDates[sortedDates.length - 1]).dayEndUtc.toISOString()

  const apptsRes = await payload.find({
    collection: 'appointments',
    where: {
      and: [
        { barber: { equals: barberId } },
        { status: { in: ['pending', 'confirmed'] } },
        { startTime: { less_than: rangeEndIso } },
        { endTime: { greater_than: rangeStartIso } },
      ],
    },
    limit: 500,
    depth: 0,
    overrideAccess: true,
  })

  const entryByDate = new Map(entries.map((e) => [e.date, e]))
  const conflicts: ConflictItem[] = []

  for (const appt of apptsRes.docs) {
    const startDate = new Date(appt.startTime)
    const endDate = new Date(appt.endTime)
    const localDate = getKyivDateString(startDate)
    const entry = entryByDate.get(localDate)
    if (!entry) continue

    let isConflict = false
    if (!entry.isWorking) {
      isConflict = true
    } else if (entry.startTime && entry.endTime) {
      const workStartMs = kyivDateTimeToUtc(localDate, entry.startTime).getTime()
      const workEndMs = kyivDateTimeToUtc(localDate, entry.endTime).getTime()
      if (startDate.getTime() < workStartMs || endDate.getTime() > workEndMs) {
        isConflict = true
      }
    }

    if (isConflict) {
      conflicts.push({
        date: localDate,
        startTime: formatKyivTime(startDate),
        endTime: formatKyivTime(endDate),
        clientName: appt.clientName || 'Клієнт',
      })
    }
  }

  return conflicts
}

function formatConflictMessage(conflicts: ConflictItem[]): string {
  const preview = conflicts
    .slice(0, 3)
    .map((c) => `${c.date} о ${c.startTime} (${c.clientName})`)
    .join(', ')
  const suffix = conflicts.length > 3 ? ` та ще ${conflicts.length - 3}` : ''
  return `Увага: на обраний час є активні записи (${conflicts.length}): ${preview}${suffix}.`
}

export async function GET(request: Request) {
  const { payload, user, isAdmin, barberProfileId } = await getActor(request)
  if (!user) {
    return NextResponse.json({ error: 'Необхідна авторизація.' }, { status: 401 })
  }

  const { searchParams } = new URL(request.url)
  const today = getKyivDateString(new Date())
  const startDate = searchParams.get('startDate') || `${today.slice(0, 7)}-01`
  let endDate = searchParams.get('endDate') || ''

  if (!isValidDateString(startDate)) {
    return NextResponse.json({ error: 'Некоректний формат startDate.' }, { status: 400 })
  }

  if (!endDate) {
    const [y, m] = startDate.split('-').map(Number)
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate()
    endDate = `${y}-${String(m).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`
  }

  if (!isValidDateString(endDate) || endDate < startDate) {
    return NextResponse.json({ error: 'Некоректний діапазон дат.' }, { status: 400 })
  }

  const dates: string[] = []
  let cursor = startDate
  while (cursor <= endDate && dates.length < 45) {
    dates.push(cursor)
    cursor = shiftDateString(cursor, 1)
  }

  const barbersRes = await payload.find({
    collection: 'barbers',
    where: { isActive: { equals: true } },
    sort: 'id',
    limit: 50,
    depth: 1,
    overrideAccess: true,
  })

  const effectiveMap = await getEffectiveWorkHoursMap(payload, barbersRes.docs, dates)
  const barberIds = barbersRes.docs.map((b) => b.id)

  const rangeStartIso = getKyivDayRangeUtc(dates[0]).dayStartUtc.toISOString()
  const rangeEndIso = getKyivDayRangeUtc(dates[dates.length - 1]).dayEndUtc.toISOString()

  const apptsRes =
    barberIds.length === 0
      ? { docs: [] }
      : await payload.find({
          collection: 'appointments',
          where: {
            and: [
              { barber: { in: barberIds } },
              { status: { in: ['pending', 'confirmed'] } },
              { startTime: { less_than: rangeEndIso } },
              { endTime: { greater_than: rangeStartIso } },
            ],
          },
          limit: 1000,
          depth: 0,
          overrideAccess: true,
        })

  const apptCounts = new Map<string, number>()
  for (const appt of apptsRes.docs) {
    const bId = extractRelationshipId(appt.barber)
    if (bId === null) continue
    const dStr = getKyivDateString(new Date(appt.startTime))
    const key = scheduleKey(bId, dStr)
    apptCounts.set(key, (apptCounts.get(key) ?? 0) + 1)
  }

  const cells: Record<string, EffectiveWorkHours & { activeAppointments: number }> = {}
  const barbersWithSummary = barbersRes.docs.map((b) => {
    const barberCellsByDate: Record<string, EffectiveWorkHours> = {}
    for (const d of dates) {
      const key = scheduleKey(b.id, d)
      const eff = effectiveMap.get(key) ?? resolveEffectiveWorkHours(b.workingHours, d, null)
      barberCellsByDate[d] = eff
      cells[key] = {
        ...eff,
        activeAppointments: apptCounts.get(key) ?? 0,
      }
    }
    return {
      id: b.id,
      name: b.name,
      grade: b.grade ?? 'barber',
      photoUrl: getMediaUrl(b.photo),
      summary: computeBarberPeriodSummary(b.workingHours, dates, barberCellsByDate),
    }
  })

  return NextResponse.json({
    startDate: dates[0],
    endDate: dates[dates.length - 1],
    dates,
    actor: {
      role: isAdmin ? 'admin' : 'barber',
      barberProfileId,
    },
    barbers: barbersWithSummary,
    cells,
  })
}

export async function PUT(request: Request) {
  const { payload, user, isAdmin } = await getActor(request)
  if (!user) {
    return NextResponse.json({ error: 'Необхідна авторизація.' }, { status: 401 })
  }
  if (!isAdmin) {
    return NextResponse.json(
      { error: 'Редагувати графік роботи може лише адміністратор.' },
      { status: 403 },
    )
  }

  let body: {
    barberId?: number
    date?: string
    dayType?: WorkDayType
    isWorking?: boolean
    startTime?: string
    endTime?: string
    note?: string
    force?: boolean
  }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return NextResponse.json({ error: 'Некоректний JSON.' }, { status: 400 })
  }

  const barberId = Number(body.barberId)
  const date = typeof body.date === 'string' ? body.date.trim() : ''
  const dayType: WorkDayType =
    body.dayType && ['working', 'day_off', 'sick_leave', 'vacation'].includes(body.dayType)
      ? body.dayType
      : body.isWorking === false
        ? 'day_off'
        : 'working'
  const isWorking = dayType === 'working'
  const startTime = typeof body.startTime === 'string' ? body.startTime.trim() : ''
  const endTime = typeof body.endTime === 'string' ? body.endTime.trim() : ''
  const note = typeof body.note === 'string' ? body.note.trim() : ''

  if (!Number.isInteger(barberId) || barberId <= 0 || !isValidDateString(date)) {
    return NextResponse.json({ error: 'Вкажіть коректного барбера та дату.' }, { status: 400 })
  }

  if (isWorking) {
    if (!TIME_REGEX.test(startTime) || !TIME_REGEX.test(endTime)) {
      return NextResponse.json({ error: 'Час має бути у форматі HH:mm.' }, { status: 400 })
    }
    if (timeToMinutes(endTime) <= timeToMinutes(startTime)) {
      return NextResponse.json(
        { error: 'Час кінця зміни має бути пізніше за час початку.' },
        { status: 400 },
      )
    }
  }

  if (!body.force) {
    const conflicts = await findConflictingAppointments(payload, barberId, [
      { date, isWorking, startTime, endTime },
    ])
    if (conflicts.length > 0) {
      return NextResponse.json(
        {
          error: formatConflictMessage(conflicts),
          conflicts,
          conflictCount: conflicts.length,
        },
        { status: 409 },
      )
    }
  }

  const existing = await payload.find({
    collection: 'work-schedules',
    where: {
      and: [{ barber: { equals: barberId } }, { date: { equals: date } }],
    },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })

  const data = {
    barber: barberId,
    date,
    dayType,
    isWorking,
    startTime: isWorking ? startTime : null,
    endTime: isWorking ? endTime : null,
    note: note || null,
  }

  if (existing.docs[0]) {
    await payload.update({
      collection: 'work-schedules',
      id: existing.docs[0].id,
      data,
      overrideAccess: true,
    })
  } else {
    await payload.create({
      collection: 'work-schedules',
      data,
      overrideAccess: true,
    })
  }

  return NextResponse.json({ ok: true })
}

export async function POST(request: Request) {
  const { payload, user, isAdmin } = await getActor(request)
  if (!user) {
    return NextResponse.json({ error: 'Необхідна авторизація.' }, { status: 401 })
  }
  if (!isAdmin) {
    return NextResponse.json(
      { error: 'Редагувати графік роботи може лише адміністратор.' },
      { status: 403 },
    )
  }

  let body: {
    barberId?: number
    startDate?: string
    endDate?: string
    pattern?: BulkSchedulePattern
    startTime?: string
    endTime?: string
    note?: string
    force?: boolean
  }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return NextResponse.json({ error: 'Некоректний JSON.' }, { status: 400 })
  }

  const barberId = Number(body.barberId)
  const startDate = typeof body.startDate === 'string' ? body.startDate.trim() : ''
  const endDate = typeof body.endDate === 'string' ? body.endDate.trim() : ''
  const pattern = body.pattern ?? 'weekdays'
  const startTime = typeof body.startTime === 'string' ? body.startTime.trim() : '10:00'
  const endTime = typeof body.endTime === 'string' ? body.endTime.trim() : '20:00'
  const note = typeof body.note === 'string' ? body.note.trim() : ''

  if (!Number.isInteger(barberId) || barberId <= 0) {
    return NextResponse.json({ error: 'Оберіть барбера.' }, { status: 400 })
  }

  const entries = generateBulkScheduleEntries({
    startDate,
    endDate,
    pattern,
    startTime,
    endTime,
    note,
  })

  if (entries.length === 0) {
    return NextResponse.json({ error: 'Вкажіть коректний діапазон дат.' }, { status: 400 })
  }

  if (pattern !== 'days_off' && pattern !== 'sick_leave' && pattern !== 'vacation') {
    if (!TIME_REGEX.test(startTime) || !TIME_REGEX.test(endTime)) {
      return NextResponse.json({ error: 'Час має бути у форматі HH:mm.' }, { status: 400 })
    }
    if (timeToMinutes(endTime) <= timeToMinutes(startTime)) {
      return NextResponse.json(
        { error: 'Час кінця зміни має бути пізніше за час початку.' },
        { status: 400 },
      )
    }
  }

  if (!body.force) {
    const conflicts = await findConflictingAppointments(payload, barberId, entries)
    if (conflicts.length > 0) {
      return NextResponse.json(
        {
          error: formatConflictMessage(conflicts),
          conflicts,
          conflictCount: conflicts.length,
        },
        { status: 409 },
      )
    }
  }

  const existingRes = await payload.find({
    collection: 'work-schedules',
    where: {
      and: [
        { barber: { equals: barberId } },
        { date: { in: entries.map((e) => e.date) } },
      ],
    },
    limit: entries.length + 10,
    depth: 0,
    overrideAccess: true,
  })

  const existingByDate = new Map(existingRes.docs.map((d) => [d.date, d.id]))

  for (const entry of entries) {
    const existingId = existingByDate.get(entry.date)
    const data = {
      barber: barberId,
      date: entry.date,
      dayType: entry.dayType,
      isWorking: entry.isWorking,
      startTime: entry.isWorking ? (entry.startTime ?? startTime) : null,
      endTime: entry.isWorking ? (entry.endTime ?? endTime) : null,
      note: entry.note ?? null,
    }

    if (existingId) {
      await payload.update({
        collection: 'work-schedules',
        id: existingId,
        data,
        overrideAccess: true,
      })
    } else {
      await payload.create({
        collection: 'work-schedules',
        data,
        overrideAccess: true,
      })
    }
  }

  return NextResponse.json({ ok: true, updatedCount: entries.length })
}

export async function DELETE(request: Request) {
  const { payload, user, isAdmin } = await getActor(request)
  if (!user) {
    return NextResponse.json({ error: 'Необхідна авторизація.' }, { status: 401 })
  }
  if (!isAdmin) {
    return NextResponse.json(
      { error: 'Редагувати графік роботи може лише адміністратор.' },
      { status: 403 },
    )
  }

  const { searchParams } = new URL(request.url)
  const barberId = Number(searchParams.get('barberId'))
  const date = searchParams.get('date') || ''
  const force = searchParams.get('force') === 'true'

  if (!Number.isInteger(barberId) || barberId <= 0 || !isValidDateString(date)) {
    return NextResponse.json({ error: 'Вкажіть коректного барбера та дату.' }, { status: 400 })
  }

  if (!force) {
    const barber = await payload.findByID({
      collection: 'barbers',
      id: barberId,
      depth: 0,
      overrideAccess: true,
    })
    const defaultHours = resolveEffectiveWorkHours(barber.workingHours, date, null)
    const conflicts = await findConflictingAppointments(payload, barberId, [
      {
        date,
        isWorking: defaultHours.isWorking,
        startTime: defaultHours.startTime,
        endTime: defaultHours.endTime,
      },
    ])
    if (conflicts.length > 0) {
      return NextResponse.json(
        {
          error: formatConflictMessage(conflicts),
          conflicts,
          conflictCount: conflicts.length,
        },
        { status: 409 },
      )
    }
  }

  const existing = await payload.find({
    collection: 'work-schedules',
    where: {
      and: [{ barber: { equals: barberId } }, { date: { equals: date } }],
    },
    limit: 5,
    depth: 0,
    overrideAccess: true,
  })

  for (const doc of existing.docs) {
    await payload.delete({
      collection: 'work-schedules',
      id: doc.id,
      overrideAccess: true,
    })
  }

  return NextResponse.json({ ok: true })
}
