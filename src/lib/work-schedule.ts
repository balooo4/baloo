import type { Payload } from 'payload'

import {
  getKyivDayOfWeek,
  isValidDateString,
  type WorkingHoursEntry,
} from '@/lib/availability'
import { extractRelationshipId } from '@/lib/booking'
import { timeToMinutes } from '@/utilities/time'

export type WorkDayType = 'working' | 'day_off' | 'sick_leave' | 'vacation'

export const WORK_DAY_TYPE_LABELS: Record<WorkDayType, string> = {
  working: 'Робочий день',
  day_off: 'Вихідний',
  sick_leave: 'Лікарняний',
  vacation: 'Відпустка',
}

export type WorkScheduleOverrideLike = {
  barber?: unknown
  date: string
  dayType?: WorkDayType | null
  isWorking?: boolean | null
  startTime?: string | null
  endTime?: string | null
  note?: string | null
}

export type EffectiveWorkHours = {
  dayType: WorkDayType
  isWorking: boolean
  startTime: string | null
  endTime: string | null
  isOverride: boolean
  note: string | null
}

export type BarberScheduleSource = {
  id: number
  workingHours?: WorkingHoursEntry[] | null
}

export type BulkSchedulePattern =
  | 'weekdays'
  | '2_2'
  | '5_2'
  | 'daily'
  | 'days_off'
  | 'sick_leave'
  | 'vacation'

export type BulkScheduleEntry = {
  date: string
  dayType: WorkDayType
  isWorking: boolean
  startTime?: string
  endTime?: string
  note?: string
}

export type BarberPeriodSummary = {
  workingFull: number
  workingShort: number
  workingTotal: number
  dayOff: number
  sickLeave: number
  vacation: number
}

export function shiftDateString(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0)).toISOString().slice(0, 10)
}

/**
 * Pure resolver: returns the effective working hours for a barber on `dateStr` (`YYYY-MM-DD`).
 * A `WorkSchedules` override for `(barber, date)` takes precedence over the barber's default weekly schedule.
 */
export function resolveEffectiveWorkHours(
  barberWorkingHours: WorkingHoursEntry[] | null | undefined,
  dateStr: string,
  override?: WorkScheduleOverrideLike | null,
): EffectiveWorkHours {
  if (override) {
    const note = typeof override.note === 'string' && override.note.trim() ? override.note.trim() : null
    const dayType: WorkDayType =
      override.dayType ?? (override.isWorking ? 'working' : 'day_off')

    if (dayType !== 'working' || !override.isWorking) {
      return {
        dayType: dayType === 'working' ? 'day_off' : dayType,
        isWorking: false,
        startTime: null,
        endTime: null,
        isOverride: true,
        note,
      }
    }
    if (override.startTime && override.endTime) {
      return {
        dayType: 'working',
        isWorking: true,
        startTime: override.startTime,
        endTime: override.endTime,
        isOverride: true,
        note,
      }
    }
  }

  const dow = getKyivDayOfWeek(dateStr)
  const fallback = (barberWorkingHours ?? []).find((row) => row.dayOfWeek === dow)

  if (fallback?.isWorking && fallback.startTime && fallback.endTime) {
    return {
      dayType: 'working',
      isWorking: true,
      startTime: fallback.startTime,
      endTime: fallback.endTime,
      isOverride: false,
      note: null,
    }
  }

  return {
    dayType: 'day_off',
    isWorking: false,
    startTime: null,
    endTime: null,
    isOverride: false,
    note: null,
  }
}

/**
 * Converts `EffectiveWorkHours` for a specific `YYYY-MM-DD` date into a single-day
 * `WorkingHoursEntry[]` compatible with `calculateAvailableSlots` & `isWithinBarberWorkingHours`.
 */
export function toWorkingHoursForDate(
  dateStr: string,
  effective: EffectiveWorkHours,
): WorkingHoursEntry[] {
  return [
    {
      dayOfWeek: getKyivDayOfWeek(dateStr),
      isWorking: effective.isWorking,
      startTime: effective.startTime,
      endTime: effective.endTime,
    },
  ]
}

export function scheduleKey(barberId: number, dateStr: string): string {
  return `${barberId}:${dateStr}`
}

/**
 * Batch-fetches `work-schedules` overrides for the given barbers and dates,
 * returning a Map keyed by `${barberId}:${dateStr}`.
 */
export async function getEffectiveWorkHoursMap(
  payload: Payload,
  barbers: BarberScheduleSource[],
  dates: string[],
): Promise<Map<string, EffectiveWorkHours>> {
  const result = new Map<string, EffectiveWorkHours>()
  if (barbers.length === 0 || dates.length === 0) return result

  const barberIds = barbers.map((b) => b.id)
  const overridesRes = await payload.find({
    collection: 'work-schedules',
    where: {
      and: [{ barber: { in: barberIds } }, { date: { in: dates } }],
    },
    limit: barberIds.length * dates.length + 50,
    depth: 0,
    overrideAccess: true,
  })

  const overrideMap = new Map<string, WorkScheduleOverrideLike>()
  for (const doc of overridesRes.docs) {
    const bId = extractRelationshipId(doc.barber)
    if (bId !== null && typeof doc.date === 'string') {
      overrideMap.set(scheduleKey(bId, doc.date), doc)
    }
  }

  for (const barber of barbers) {
    for (const dateStr of dates) {
      const key = scheduleKey(barber.id, dateStr)
      result.set(
        key,
        resolveEffectiveWorkHours(barber.workingHours, dateStr, overrideMap.get(key) ?? null),
      )
    }
  }

  return result
}

export async function getEffectiveWorkHours(
  payload: Payload,
  barber: BarberScheduleSource,
  dateStr: string,
): Promise<EffectiveWorkHours> {
  const map = await getEffectiveWorkHoursMap(payload, [barber], [dateStr])
  return (
    map.get(scheduleKey(barber.id, dateStr)) ??
    resolveEffectiveWorkHours(barber.workingHours, dateStr, null)
  )
}

export function generateBulkScheduleEntries(input: {
  startDate: string
  endDate: string
  pattern: BulkSchedulePattern
  startTime?: string
  endTime?: string
  note?: string
}): BulkScheduleEntry[] {
  const { startDate, endDate, pattern, startTime = '10:00', endTime = '20:00', note } = input
  if (!isValidDateString(startDate) || !isValidDateString(endDate) || startDate > endDate) {
    return []
  }

  const entries: BulkScheduleEntry[] = []
  let current = startDate
  let idx = 0
  const MAX_DAYS = 93

  while (current <= endDate && idx < MAX_DAYS) {
    const dow = getKyivDayOfWeek(current)
    let dayType: WorkDayType = 'working'

    if (pattern === 'weekdays') {
      dayType = dow >= 1 && dow <= 5 ? 'working' : 'day_off'
    } else if (pattern === '2_2') {
      dayType = idx % 4 < 2 ? 'working' : 'day_off'
    } else if (pattern === '5_2') {
      dayType = idx % 7 < 5 ? 'working' : 'day_off'
    } else if (pattern === 'days_off') {
      dayType = 'day_off'
    } else if (pattern === 'sick_leave') {
      dayType = 'sick_leave'
    } else if (pattern === 'vacation') {
      dayType = 'vacation'
    }

    const isWorking = dayType === 'working'
    entries.push({
      date: current,
      dayType,
      isWorking,
      ...(isWorking ? { startTime, endTime } : {}),
      ...(note?.trim() ? { note: note.trim() } : {}),
    })

    current = shiftDateString(current, 1)
    idx += 1
  }

  return entries
}

export function computeBarberPeriodSummary(
  barberWorkingHours: WorkingHoursEntry[] | null | undefined,
  dates: string[],
  cellsByDate: Record<string, EffectiveWorkHours>,
): BarberPeriodSummary {
  const workingDurations = (barberWorkingHours ?? [])
    .filter((w) => w.isWorking && w.startTime && w.endTime)
    .map((w) => timeToMinutes(w.endTime!) - timeToMinutes(w.startTime!))
    .filter((m) => m > 0)
  const fallbackStandardMins = workingDurations[0] ?? 600

  let workingFull = 0
  let workingShort = 0
  let dayOff = 0
  let sickLeave = 0
  let vacation = 0

  for (const dateStr of dates) {
    const cell = cellsByDate[dateStr]
    if (!cell) continue

    if (!cell.isWorking) {
      if (cell.dayType === 'sick_leave') sickLeave += 1
      else if (cell.dayType === 'vacation') vacation += 1
      else dayOff += 1
      continue
    }

    const shiftMins =
      cell.startTime && cell.endTime
        ? timeToMinutes(cell.endTime) - timeToMinutes(cell.startTime)
        : 0

    const dow = getKyivDayOfWeek(dateStr)
    const dowRow = (barberWorkingHours ?? []).find((w) => w.dayOfWeek === dow)
    const expectedMins =
      dowRow?.isWorking && dowRow.startTime && dowRow.endTime
        ? timeToMinutes(dowRow.endTime) - timeToMinutes(dowRow.startTime)
        : fallbackStandardMins

    if (shiftMins > 0 && shiftMins < expectedMins) {
      workingShort += 1
    } else {
      workingFull += 1
    }
  }

  return {
    workingFull,
    workingShort,
    workingTotal: workingFull + workingShort,
    dayOff,
    sickLeave,
    vacation,
  }
}
