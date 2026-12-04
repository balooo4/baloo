import { describe, expect, it } from 'vitest'

import {
  aggregateAnalytics,
  computeCommissionSplit,
  computeUtilizationPercent,
  resolveBarberCommissionPercent,
} from '../analytics'
import { scheduleKey, type EffectiveWorkHours } from '../work-schedule'

describe('resolveBarberCommissionPercent', () => {
  it('prefers barber individual override over global default', () => {
    expect(resolveBarberCommissionPercent(50, 45)).toBe(50)
    expect(resolveBarberCommissionPercent(0, 45)).toBe(0)
  })

  it('falls back to global default when barber commission is null/undefined, or 45 if global missing', () => {
    expect(resolveBarberCommissionPercent(null, 40)).toBe(40)
    expect(resolveBarberCommissionPercent(undefined, undefined)).toBe(45)
  })
})

describe('computeCommissionSplit', () => {
  it('computes rounded barberShare and exact shopNetRevenue', () => {
    expect(computeCommissionSplit(1000, 45)).toEqual({
      barberShare: 450,
      shopNetRevenue: 550,
    })
    expect(computeCommissionSplit(555, 45)).toEqual({
      barberShare: 250, // Math.round(249.75)
      shopNetRevenue: 305,
    })
  })
})

describe('computeUtilizationPercent', () => {
  it('computes utilization percentage and caps at 100', () => {
    expect(computeUtilizationPercent(300, 600)).toBe(50)
    expect(computeUtilizationPercent(700, 600)).toBe(100)
    expect(computeUtilizationPercent(120, 0)).toBe(0)
  })
})

describe('aggregateAnalytics', () => {
  it('separates actual (completed) from expected (confirmed/pending) revenue and computes client retention', () => {
    const dates = ['2026-12-04', '2026-12-05']
    const effectiveHoursMap = new Map<string, EffectiveWorkHours>([
      [
        scheduleKey(1, '2026-12-04'),
        {
          dayType: 'working',
          isWorking: true,
          startTime: '10:00',
          endTime: '20:00', // 600m
          isOverride: false,
          note: null,
        },
      ],
      [
        scheduleKey(1, '2026-12-05'),
        {
          dayType: 'day_off',
          isWorking: false,
          startTime: null,
          endTime: null,
          isOverride: false,
          note: null,
        },
      ],
    ])

    const result = aggregateAnalytics({
      barbers: [{ id: 1, name: 'Artur', photoUrl: null, commissionPercent: 50 }],
      services: [{ id: 10, title: 'Стрижка', price: 500 }],
      effectiveHoursMap,
      dates,
      globalDefaultCommissionPercent: 45,
      rangeStartIso: '2026-12-04T00:00:00.000Z',
      firstCompletedByClientId: new Map<number, string>([
        [101, '2026-11-01T10:00:00.000Z'], // returning
      ]),
      appointments: [
        {
          id: 1,
          barber: 1,
          services: [10],
          client: 101, // returning
          startTime: '2026-12-04T10:00:00.000Z',
          endTime: '2026-12-04T11:00:00.000Z', // 60m
          status: 'completed',
          price: 500,
        },
        {
          id: 2,
          barber: 1,
          services: [10],
          client: 102, // new (no prior completed)
          startTime: '2026-12-04T12:00:00.000Z',
          endTime: '2026-12-04T13:00:00.000Z', // 60m
          status: 'completed',
          price: 700,
        },
        {
          id: 3,
          barber: 1,
          services: [10],
          client: 103,
          startTime: '2026-12-04T14:00:00.000Z',
          endTime: '2026-12-04T15:00:00.000Z', // 60m
          status: 'confirmed',
          price: 600,
        },
        {
          id: 4,
          barber: 1,
          services: [10],
          client: 104,
          startTime: '2026-12-04T16:00:00.000Z',
          endTime: '2026-12-04T17:00:00.000Z',
          status: 'no_show',
          price: 500,
        },
      ],
    })

    expect(result.summary.actualRevenue).toBe(1200)
    expect(result.summary.expectedRevenue).toBe(600)
    expect(result.summary.barberShare).toBe(600)
    expect(result.summary.shopNetRevenue).toBe(600)
    expect(result.summary.completedCount).toBe(2)
    expect(result.summary.expectedCount).toBe(1)
    expect(result.summary.noShowCount).toBe(1)
    expect(result.summary.averageCheck).toBe(600)
    expect(result.summary.workedDays).toBe(1)
    expect(result.summary.utilizationPercent).toBe(30) // 180 / 600 = 30%
    expect(result.summary.newClientsCount).toBe(1)
    expect(result.summary.returningClientsCount).toBe(1)
    expect(result.topServices).toEqual([
      { serviceId: 10, title: 'Стрижка', count: 2, revenue: 1200 },
    ])
  })

  it('subtracts blockedSlots from scheduledMinutes and adds bufferMinutes to bookedMinutes', () => {
    const dates = ['2026-12-04']
    const effectiveHoursMap = new Map<string, EffectiveWorkHours>([
      [
        scheduleKey(1, '2026-12-04'),
        {
          dayType: 'working',
          isWorking: true,
          startTime: '10:00',
          endTime: '20:00', // 600m raw shift
          isOverride: false,
          note: null,
        },
      ],
    ])

    const result = aggregateAnalytics({
      barbers: [{ id: 1, name: 'Artur', photoUrl: null, bufferMinutes: 15 }],
      services: [{ id: 10, title: 'Стрижка', price: 500 }],
      effectiveHoursMap,
      dates,
      globalDefaultCommissionPercent: 45,
      blockedSlots: [
        {
          barber: 1,
          startTime: '2026-12-04T11:00:00.000Z', // 13:00-14:00 Kyiv (60m lunch)
          endTime: '2026-12-04T12:00:00.000Z',
        },
      ],
      appointments: [
        {
          id: 1,
          barber: 1,
          services: [10],
          startTime: '2026-12-04T08:00:00.000Z', // 10:00-10:45 Kyiv (45m + 15m buffer = 60m)
          endTime: '2026-12-04T08:45:00.000Z',
          status: 'completed',
          price: 500,
        },
      ],
    })

    // 600m - 60m blocked = 540m scheduled; 45m + 15m buffer = 60m booked -> 60 / 540 = 11%
    expect(result.summary.scheduledMinutes).toBe(540)
    expect(result.summary.utilizationPercent).toBe(11)
  })
})
