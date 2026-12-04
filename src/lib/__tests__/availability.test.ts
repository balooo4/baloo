import { describe, expect, it } from 'vitest'

import {
  calculateAvailableSlots,
  getKyivDayOfWeek,
  kyivDateTimeToUtc,
  mergeBarberSlots,
  type WorkingHoursEntry,
} from '../availability'

// 2026-12-01 is Tuesday (dayOfWeek = 2), EET (+02:00)
const WINTER_DATE = '2026-12-01'
// 2026-07-01 is Wednesday (dayOfWeek = 3), EEST (+03:00)
const SUMMER_DATE = '2026-07-01'

const STANDARD_SCHEDULE: WorkingHoursEntry[] = [
  { dayOfWeek: 0, isWorking: false, startTime: '10:00', endTime: '20:00' },
  { dayOfWeek: 1, isWorking: true, startTime: '10:00', endTime: '20:00' },
  { dayOfWeek: 2, isWorking: true, startTime: '10:00', endTime: '20:00' },
  { dayOfWeek: 3, isWorking: true, startTime: '10:00', endTime: '20:00' },
  { dayOfWeek: 4, isWorking: true, startTime: '10:00', endTime: '20:00' },
  { dayOfWeek: 5, isWorking: true, startTime: '10:00', endTime: '20:00' },
  { dayOfWeek: 6, isWorking: true, startTime: '10:00', endTime: '20:00' },
]

describe('Europe/Kyiv timezone helpers', () => {
  it('converts winter EET (+02:00) wall-clock time to UTC', () => {
    expect(kyivDateTimeToUtc(WINTER_DATE, '10:00').toISOString()).toBe('2026-12-01T08:00:00.000Z')
    expect(kyivDateTimeToUtc(WINTER_DATE, '20:00').toISOString()).toBe('2026-12-01T18:00:00.000Z')
  })

  it('converts summer EEST (+03:00) wall-clock time to UTC', () => {
    expect(kyivDateTimeToUtc(SUMMER_DATE, '10:00').toISOString()).toBe('2026-07-01T07:00:00.000Z')
  })

  it('resolves dayOfWeek accurately', () => {
    expect(getKyivDayOfWeek('2026-11-29')).toBe(0) // Sunday
    expect(getKyivDayOfWeek(WINTER_DATE)).toBe(2) // Tuesday
  })
})

describe('calculateAvailableSlots', () => {
  it('generates 30-min stepped slots for a normal working day and enforces end-of-day boundary', () => {
    const slots = calculateAvailableSlots({
      date: WINTER_DATE,
      durationMinutes: 60,
      workingHours: STANDARD_SCHEDULE,
      busyIntervals: [],
      now: new Date('2026-11-30T10:00:00.000Z'),
    })

    // 10:00 to 19:00 inclusive (19:30 + 60m = 20:30 > 20:00, so 19:30 is excluded)
    expect(slots).toHaveLength(19)
    expect(slots[0]).toEqual({
      startTime: '2026-12-01T08:00:00.000Z',
      endTime: '2026-12-01T09:00:00.000Z',
      localStartTime: '10:00',
      localEndTime: '11:00',
    })
    expect(slots.at(-1)).toEqual({
      startTime: '2026-12-01T17:00:00.000Z',
      endTime: '2026-12-01T18:00:00.000Z',
      localStartTime: '19:00',
      localEndTime: '20:00',
    })
  })

  it('returns empty array on a non-working day', () => {
    const slots = calculateAvailableSlots({
      date: '2026-11-29', // Sunday
      durationMinutes: 30,
      workingHours: STANDARD_SCHEDULE,
      busyIntervals: [],
      now: new Date('2026-11-28T10:00:00.000Z'),
    })
    expect(slots).toEqual([])
  })

  it('excludes slots overlapping a lunch BlockedSlot', () => {
    const slots = calculateAvailableSlots({
      date: WINTER_DATE,
      durationMinutes: 60,
      workingHours: STANDARD_SCHEDULE,
      busyIntervals: [
        {
          kind: 'blocked',
          startTime: kyivDateTimeToUtc(WINTER_DATE, '13:00'),
          endTime: kyivDateTimeToUtc(WINTER_DATE, '14:00'),
        },
      ],
      now: new Date('2026-11-30T10:00:00.000Z'),
    })

    const localStarts = slots.map((s) => s.localStartTime)
    // 12:00-13:00 is free (half-open); 12:30-13:30, 13:00-14:00, 13:30-14:30 overlap 13:00-14:00
    expect(localStarts).toContain('12:00')
    expect(localStarts).not.toContain('12:30')
    expect(localStarts).not.toContain('13:00')
    expect(localStarts).not.toContain('13:30')
    expect(localStarts).toContain('14:00')
  })

  it('blocks pending and confirmed appointments, but ignores cancelled and completed', () => {
    const slots = calculateAvailableSlots({
      date: WINTER_DATE,
      durationMinutes: 30,
      workingHours: STANDARD_SCHEDULE,
      busyIntervals: [
        {
          kind: 'appointment',
          status: 'pending',
          startTime: kyivDateTimeToUtc(WINTER_DATE, '10:00'),
          endTime: kyivDateTimeToUtc(WINTER_DATE, '10:45'),
        },
        {
          kind: 'appointment',
          status: 'confirmed',
          startTime: kyivDateTimeToUtc(WINTER_DATE, '11:00'),
          endTime: kyivDateTimeToUtc(WINTER_DATE, '11:30'),
        },
        {
          kind: 'appointment',
          status: 'cancelled',
          startTime: kyivDateTimeToUtc(WINTER_DATE, '12:00'),
          endTime: kyivDateTimeToUtc(WINTER_DATE, '12:30'),
        },
        {
          kind: 'appointment',
          status: 'completed',
          startTime: kyivDateTimeToUtc(WINTER_DATE, '14:00'),
          endTime: kyivDateTimeToUtc(WINTER_DATE, '14:30'),
        },
      ],
      now: new Date('2026-11-30T10:00:00.000Z'),
    })

    const localStarts = slots.map((s) => s.localStartTime)
    // 10:00-10:45 pending blocks 10:00 and 10:30
    expect(localStarts).not.toContain('10:00')
    expect(localStarts).not.toContain('10:30')
    // 11:00-11:30 confirmed blocks 11:00
    expect(localStarts).not.toContain('11:00')
    expect(localStarts).toContain('11:30')
    // cancelled & completed do NOT block
    expect(localStarts).toContain('12:00')
    expect(localStarts).toContain('14:00')
  })

  it('filters out past slots and enforces 30-minute minimum lead time for today', () => {
    // Current time: 14:15 Kyiv (12:15 UTC). Earliest allowed = 14:45 Kyiv -> first 30m slot is 15:00
    const now = kyivDateTimeToUtc(WINTER_DATE, '14:15')
    const slots = calculateAvailableSlots({
      date: WINTER_DATE,
      durationMinutes: 30,
      workingHours: STANDARD_SCHEDULE,
      busyIntervals: [],
      now,
    })

    expect(slots[0]?.localStartTime).toBe('15:00')
  })

  it('extends active appointment busy window by bufferMinutes without affecting blocked slots', () => {
    const slots = calculateAvailableSlots({
      date: WINTER_DATE,
      durationMinutes: 30,
      workingHours: [{ dayOfWeek: 2, isWorking: true, startTime: '10:00', endTime: '12:00' }],
      bufferMinutes: 15,
      busyIntervals: [
        {
          kind: 'appointment',
          status: 'confirmed',
          startTime: kyivDateTimeToUtc(WINTER_DATE, '10:00'),
          endTime: kyivDateTimeToUtc(WINTER_DATE, '10:30'),
        },
      ],
      now: new Date('2026-11-30T10:00:00.000Z'),
    })

    // 10:00-10:30 + 15m buffer = 10:45 -> 10:30 is blocked, 11:00 is available
    expect(slots.map((s) => s.localStartTime)).toEqual(['11:00', '11:30'])
  })
})

describe('mergeBarberSlots ("any" barber)', () => {
  it('merges slots across barbers and lists availableBarberIds per slot', () => {
    const barber1Slots = calculateAvailableSlots({
      date: WINTER_DATE,
      durationMinutes: 60,
      workingHours: [{ dayOfWeek: 2, isWorking: true, startTime: '10:00', endTime: '12:00' }],
      busyIntervals: [
        {
          kind: 'appointment',
          status: 'confirmed',
          startTime: kyivDateTimeToUtc(WINTER_DATE, '10:00'),
          endTime: kyivDateTimeToUtc(WINTER_DATE, '11:00'),
        },
      ],
      now: new Date('2026-11-30T10:00:00.000Z'),
    })

    const barber2Slots = calculateAvailableSlots({
      date: WINTER_DATE,
      durationMinutes: 60,
      workingHours: [{ dayOfWeek: 2, isWorking: true, startTime: '10:00', endTime: '12:00' }],
      busyIntervals: [],
      now: new Date('2026-11-30T10:00:00.000Z'),
    })

    const merged = mergeBarberSlots([
      { barberId: 1, slots: barber1Slots },
      { barberId: 2, slots: barber2Slots },
    ])

    expect(merged.map((s) => ({ time: s.localStartTime, barbers: s.availableBarberIds }))).toEqual([
      { time: '10:00', barbers: [2] },
      { time: '10:30', barbers: [2] },
      { time: '11:00', barbers: [1, 2] },
    ])
  })
})
