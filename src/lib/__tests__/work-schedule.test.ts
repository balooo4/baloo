import { describe, expect, it } from 'vitest'

import { calculateAvailableSlots } from '../availability'
import {
  computeBarberPeriodSummary,
  generateBulkScheduleEntries,
  resolveEffectiveWorkHours,
  toWorkingHoursForDate,
} from '../work-schedule'

describe('resolveEffectiveWorkHours', () => {
  const defaultWeekly = [
    { dayOfWeek: 1, isWorking: true, startTime: '10:00', endTime: '20:00' }, // Monday
    { dayOfWeek: 0, isWorking: false, startTime: '10:00', endTime: '20:00' }, // Sunday
  ]

  it('falls back to barber weekly schedule when no override exists', () => {
    // 2026-12-07 is Monday
    expect(resolveEffectiveWorkHours(defaultWeekly, '2026-12-07', null)).toEqual({
      dayType: 'working',
      isWorking: true,
      startTime: '10:00',
      endTime: '20:00',
      isOverride: false,
      note: null,
    })

    // 2026-12-06 is Sunday
    expect(resolveEffectiveWorkHours(defaultWeekly, '2026-12-06', null)).toEqual({
      dayType: 'day_off',
      isWorking: false,
      startTime: null,
      endTime: null,
      isOverride: false,
      note: null,
    })
  })

  it('uses day-off / sick_leave / vacation override even when weekly schedule says working', () => {
    const eff = resolveEffectiveWorkHours(defaultWeekly, '2026-12-07', {
      date: '2026-12-07',
      dayType: 'sick_leave',
      isWorking: false,
      note: 'ГРВІ',
    })
    expect(eff).toEqual({
      dayType: 'sick_leave',
      isWorking: false,
      startTime: null,
      endTime: null,
      isOverride: true,
      note: 'ГРВІ',
    })

    const slots = calculateAvailableSlots({
      date: '2026-12-07',
      durationMinutes: 60,
      workingHours: toWorkingHoursForDate('2026-12-07', eff),
      busyIntervals: [],
      now: new Date('2026-12-06T08:00:00.000Z'),
    })
    expect(slots).toEqual([])
  })

  it('respects shortened shift override boundaries in slot calculation', () => {
    const eff = resolveEffectiveWorkHours(defaultWeekly, '2026-12-07', {
      date: '2026-12-07',
      dayType: 'working',
      isWorking: true,
      startTime: '12:00',
      endTime: '14:00',
      note: 'Скорочений день',
    })
    expect(eff).toEqual({
      dayType: 'working',
      isWorking: true,
      startTime: '12:00',
      endTime: '14:00',
      isOverride: true,
      note: 'Скорочений день',
    })

    const slots = calculateAvailableSlots({
      date: '2026-12-07',
      durationMinutes: 60,
      workingHours: toWorkingHoursForDate('2026-12-07', eff),
      busyIntervals: [],
      now: new Date('2026-12-06T08:00:00.000Z'),
    })
    expect(slots.map((s) => s.localStartTime)).toEqual(['12:00', '12:30', '13:00'])
  })

  it('allows turning a default Sunday off into a working shift override', () => {
    const eff = resolveEffectiveWorkHours(defaultWeekly, '2026-12-06', {
      date: '2026-12-06',
      dayType: 'working',
      isWorking: true,
      startTime: '11:00',
      endTime: '13:00',
    })
    const slots = calculateAvailableSlots({
      date: '2026-12-06',
      durationMinutes: 60,
      workingHours: toWorkingHoursForDate('2026-12-06', eff),
      busyIntervals: [],
      now: new Date('2026-12-05T08:00:00.000Z'),
    })
    expect(slots.map((s) => s.localStartTime)).toEqual(['11:00', '11:30', '12:00'])
  })
})

describe('generateBulkScheduleEntries', () => {
  it('generates weekdays pattern (Mon-Fri working, Sat-Sun off)', () => {
    // 2026-12-04 (Fri) to 2026-12-07 (Mon)
    const entries = generateBulkScheduleEntries({
      startDate: '2026-12-04',
      endDate: '2026-12-07',
      pattern: 'weekdays',
      startTime: '10:00',
      endTime: '20:00',
    })
    expect(entries).toEqual([
      {
        date: '2026-12-04',
        dayType: 'working',
        isWorking: true,
        startTime: '10:00',
        endTime: '20:00',
      },
      { date: '2026-12-05', dayType: 'day_off', isWorking: false },
      { date: '2026-12-06', dayType: 'day_off', isWorking: false },
      {
        date: '2026-12-07',
        dayType: 'working',
        isWorking: true,
        startTime: '10:00',
        endTime: '20:00',
      },
    ])
  })

  it('generates 2/2 shift pattern', () => {
    const entries = generateBulkScheduleEntries({
      startDate: '2026-12-01',
      endDate: '2026-12-06',
      pattern: '2_2',
      startTime: '09:00',
      endTime: '21:00',
    })
    expect(entries.map((e) => e.isWorking)).toEqual([true, true, false, false, true, true])
  })

  it('generates sick_leave and vacation patterns', () => {
    const sick = generateBulkScheduleEntries({
      startDate: '2026-12-01',
      endDate: '2026-12-02',
      pattern: 'sick_leave',
      note: 'Лікарняний',
    })
    expect(sick).toEqual([
      { date: '2026-12-01', dayType: 'sick_leave', isWorking: false, note: 'Лікарняний' },
      { date: '2026-12-02', dayType: 'sick_leave', isWorking: false, note: 'Лікарняний' },
    ])

    const vac = generateBulkScheduleEntries({
      startDate: '2026-12-10',
      endDate: '2026-12-11',
      pattern: 'vacation',
    })
    expect(vac).toEqual([
      { date: '2026-12-10', dayType: 'vacation', isWorking: false },
      { date: '2026-12-11', dayType: 'vacation', isWorking: false },
    ])
  })
})

describe('computeBarberPeriodSummary', () => {
  const defaultWeekly = [
    { dayOfWeek: 1, isWorking: true, startTime: '10:00', endTime: '20:00' }, // 600m
    { dayOfWeek: 2, isWorking: true, startTime: '10:00', endTime: '20:00' }, // 600m
  ]

  it('counts full, shortened, day_off, sick_leave, and vacation days accurately', () => {
    const dates = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']
    const summary = computeBarberPeriodSummary(defaultWeekly, dates, {
      '2026-12-07': {
        dayType: 'working',
        isWorking: true,
        startTime: '10:00',
        endTime: '20:00',
        isOverride: false,
        note: null,
      },
      '2026-12-08': {
        dayType: 'working',
        isWorking: true,
        startTime: '10:00',
        endTime: '16:00', // shortened
        isOverride: true,
        note: null,
      },
      '2026-12-09': {
        dayType: 'day_off',
        isWorking: false,
        startTime: null,
        endTime: null,
        isOverride: false,
        note: null,
      },
      '2026-12-10': {
        dayType: 'sick_leave',
        isWorking: false,
        startTime: null,
        endTime: null,
        isOverride: true,
        note: null,
      },
      '2026-12-11': {
        dayType: 'vacation',
        isWorking: false,
        startTime: null,
        endTime: null,
        isOverride: true,
        note: null,
      },
    })

    expect(summary).toEqual({
      workingFull: 1,
      workingShort: 1,
      workingTotal: 2,
      dayOff: 1,
      sickLeave: 1,
      vacation: 1,
    })
  })
})
