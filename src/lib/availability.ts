import { timeToMinutes } from '@/utilities/time'

export const SHOP_TIMEZONE = 'Europe/Kyiv'
export const SLOT_STEP_MINUTES = 30
export const MIN_LEAD_TIME_MINUTES = 30

export type WorkingHoursEntry = {
  dayOfWeek?: number | null
  isWorking?: boolean | null
  startTime?: string | null
  endTime?: string | null
}

export type BusyInterval = {
  startTime: string | Date
  endTime: string | Date
  kind: 'blocked' | 'appointment'
  status?: string | null
}

export type TimeSlot = {
  startTime: string
  endTime: string
  localStartTime: string
  localEndTime: string
}

export type MergedTimeSlot = TimeSlot & {
  availableBarberIds: number[]
}

const kyivPartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: SHOP_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

function getKyivWallClockParts(date: Date) {
  const parts = kyivPartsFormatter.formatToParts(date)
  const get = (type: Intl.DateTimeFormatPartTypes): number => {
    const val = parts.find((p) => p.type === type)?.value
    return Number(val ?? '0')
  }
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  }
}

function getKyivOffsetMs(utcMs: number): number {
  const p = getKyivWallClockParts(new Date(utcMs))
  const kyivAsUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0)
  return kyivAsUtcMs - utcMs
}

export function isValidDateString(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

/**
 * Converts a `YYYY-MM-DD` date + `HH:mm` wall-clock time in `Europe/Kyiv`
 * to an exact UTC `Date`, handling EET (+02:00) / EEST (+03:00) transitions.
 */
export function kyivDateTimeToUtc(dateStr: string, timeStr: string): Date {
  const [year, month, day] = dateStr.split('-').map(Number)
  const [hour, minute] = timeStr.split(':').map(Number)
  const targetAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0)

  const firstGuessMs = targetAsUtcMs - getKyivOffsetMs(targetAsUtcMs)
  const refinedMs = targetAsUtcMs - getKyivOffsetMs(firstGuessMs)
  return new Date(refinedMs)
}

/**
 * Returns 0 = Sunday … 6 = Saturday for a `YYYY-MM-DD` date in `Europe/Kyiv`.
 */
export function getKyivDayOfWeek(dateStr: string): number {
  const [year, month, day] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

export function getKyivDateString(date: Date): string {
  const p = getKyivWallClockParts(date)
  const mm = String(p.month).padStart(2, '0')
  const dd = String(p.day).padStart(2, '0')
  return `${p.year}-${mm}-${dd}`
}

export function formatKyivTime(date: Date): string {
  const p = getKyivWallClockParts(date)
  const hh = String(p.hour).padStart(2, '0')
  const mm = String(p.minute).padStart(2, '0')
  return `${hh}:${mm}`
}

export function getKyivDayRangeUtc(dateStr: string): { dayStartUtc: Date; dayEndUtc: Date } {
  const dayStartUtc = kyivDateTimeToUtc(dateStr, '00:00')
  const [year, month, day] = dateStr.split('-').map(Number)
  const nextDay = new Date(Date.UTC(year, month - 1, day + 1))
  const nextDateStr = nextDay.toISOString().slice(0, 10)
  const dayEndUtc = kyivDateTimeToUtc(nextDateStr, '00:00')
  return { dayStartUtc, dayEndUtc }
}

/** Half-open interval overlap: [aStart, aEnd) overlaps [bStart, bEnd). */
export function intervalsOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): boolean {
  return aStart < bEnd && aEnd > bStart
}

export function isActiveBusyInterval(interval: BusyInterval): boolean {
  if (interval.kind === 'blocked') return true
  return interval.status === 'pending' || interval.status === 'confirmed'
}

export type CalculateAvailableSlotsInput = {
  date: string
  durationMinutes: number
  workingHours: WorkingHoursEntry[] | null | undefined
  busyIntervals: BusyInterval[]
  bufferMinutes?: number
  now?: Date
  stepMinutes?: number
  minLeadTimeMinutes?: number
}

/**
 * Pure, deterministic slot generator for a single barber on a `YYYY-MM-DD` date (`Europe/Kyiv`).
 */
export function calculateAvailableSlots(input: CalculateAvailableSlotsInput): TimeSlot[] {
  const {
    date,
    durationMinutes,
    workingHours,
    busyIntervals,
    bufferMinutes = 0,
    now = new Date(),
    stepMinutes = SLOT_STEP_MINUTES,
    minLeadTimeMinutes = MIN_LEAD_TIME_MINUTES,
  } = input

  if (!isValidDateString(date) || durationMinutes <= 0 || !workingHours?.length) {
    return []
  }

  const dayOfWeek = getKyivDayOfWeek(date)
  const daySchedule = workingHours.find((row) => row.dayOfWeek === dayOfWeek)
  if (!daySchedule?.isWorking || !daySchedule.startTime || !daySchedule.endTime) {
    return []
  }

  if (timeToMinutes(daySchedule.endTime) <= timeToMinutes(daySchedule.startTime)) {
    return []
  }

  const workStartMs = kyivDateTimeToUtc(date, daySchedule.startTime).getTime()
  const workEndMs = kyivDateTimeToUtc(date, daySchedule.endTime).getTime()
  const durationMs = durationMinutes * 60_000
  const stepMs = stepMinutes * 60_000
  const earliestAllowedMs = now.getTime() + minLeadTimeMinutes * 60_000

  const bufferMs = bufferMinutes > 0 ? bufferMinutes * 60_000 : 0
  const activeBusy = busyIntervals
    .filter(isActiveBusyInterval)
    .map((item) => ({
      startMs: new Date(item.startTime).getTime(),
      endMs:
        new Date(item.endTime).getTime() + (item.kind === 'appointment' ? bufferMs : 0),
    }))
    .filter((item) => Number.isFinite(item.startMs) && Number.isFinite(item.endMs))

  const slots: TimeSlot[] = []

  for (let slotStartMs = workStartMs; slotStartMs + durationMs <= workEndMs; slotStartMs += stepMs) {
    if (slotStartMs < earliestAllowedMs) continue

    const slotEndMs = slotStartMs + durationMs
    const hasConflict = activeBusy.some((busy) =>
      intervalsOverlap(slotStartMs, slotEndMs, busy.startMs, busy.endMs),
    )

    if (hasConflict) continue

    const startDate = new Date(slotStartMs)
    const endDate = new Date(slotEndMs)

    slots.push({
      startTime: startDate.toISOString(),
      endTime: endDate.toISOString(),
      localStartTime: formatKyivTime(startDate),
      localEndTime: formatKyivTime(endDate),
    })
  }

  return slots
}

export function mergeBarberSlots(
  barberSlots: Array<{ barberId: number; slots: TimeSlot[] }>,
): MergedTimeSlot[] {
  const byStartTime = new Map<string, MergedTimeSlot>()

  for (const { barberId, slots } of barberSlots) {
    for (const slot of slots) {
      const existing = byStartTime.get(slot.startTime)
      if (existing) {
        if (!existing.availableBarberIds.includes(barberId)) {
          existing.availableBarberIds.push(barberId)
        }
      } else {
        byStartTime.set(slot.startTime, {
          ...slot,
          availableBarberIds: [barberId],
        })
      }
    }
  }

  return Array.from(byStartTime.values()).sort(
    (a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime(),
  )
}
