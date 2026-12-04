import { getKyivDateString, kyivDateTimeToUtc } from '@/lib/availability'
import { extractRelationshipId } from '@/lib/booking'
import { extractAppointmentServiceIds } from '@/lib/pricing'
import { scheduleKey, type EffectiveWorkHours } from '@/lib/work-schedule'
import { timeToMinutes } from '@/utilities/time'

export type AnalyticsBarberInput = {
  id: number
  name: string
  photoUrl: string | null
  commissionPercent?: number | null
  bufferMinutes?: number | null
}

export type AnalyticsBlockedSlotInput = {
  barber: unknown
  startTime: string
  endTime: string
}

export type AnalyticsAppointmentInput = {
  id: number
  barber: unknown
  services?: unknown
  service?: unknown
  client?: unknown
  startTime: string
  endTime: string
  status: string
  price?: number | null
}

export type AnalyticsServiceInput = {
  id: number
  title: string
  price: number
}

export type AnalyticsBarberRow = {
  barberId: number
  name: string
  photoUrl: string | null
  completedCount: number
  expectedCount: number
  noShowCount: number
  cancelledCount: number
  workedDays: number
  scheduledMinutes: number
  bookedMinutes: number
  utilizationPercent: number
  actualRevenue: number
  expectedRevenue: number
  commissionPercent: number
  barberShare: number
  shopNetRevenue: number
  averageCheck: number
}

export type AnalyticsDailyPoint = {
  date: string
  actualRevenue: number
  expectedRevenue: number
  completedCount: number
  expectedCount: number
}

export type AnalyticsTopService = {
  serviceId: number
  title: string
  count: number
  revenue: number
}

export type AnalyticsResult = {
  summary: {
    actualRevenue: number
    expectedRevenue: number
    barberShare: number
    shopNetRevenue: number
    averageCheck: number
    completedCount: number
    expectedCount: number
    noShowCount: number
    cancelledCount: number
    workedDays: number
    scheduledMinutes: number
    utilizationPercent: number
    newClientsCount: number
    returningClientsCount: number
  }
  barbers: AnalyticsBarberRow[]
  daily: AnalyticsDailyPoint[]
  topServices: AnalyticsTopService[]
}

export function resolveBarberCommissionPercent(
  barberCommissionPercent: number | null | undefined,
  globalDefaultPercent: number | null | undefined,
): number {
  const fallback =
    typeof globalDefaultPercent === 'number' &&
    Number.isFinite(globalDefaultPercent) &&
    globalDefaultPercent >= 0 &&
    globalDefaultPercent <= 100
      ? globalDefaultPercent
      : 45

  if (
    typeof barberCommissionPercent === 'number' &&
    Number.isFinite(barberCommissionPercent) &&
    barberCommissionPercent >= 0 &&
    barberCommissionPercent <= 100
  ) {
    return barberCommissionPercent
  }

  return fallback
}

export function computeCommissionSplit(
  revenue: number,
  commissionPercent: number,
): { barberShare: number; shopNetRevenue: number } {
  const safeRevenue = Math.max(0, Math.round(revenue))
  const safePercent = Math.min(100, Math.max(0, commissionPercent))
  const barberShare = Math.round((safeRevenue * safePercent) / 100)
  return {
    barberShare,
    shopNetRevenue: safeRevenue - barberShare,
  }
}

export function computeUtilizationPercent(
  bookedMinutes: number,
  scheduledMinutes: number,
): number {
  if (scheduledMinutes <= 0 || bookedMinutes <= 0) return 0
  return Math.min(100, Math.round((bookedMinutes / scheduledMinutes) * 100))
}

export function aggregateAnalytics(input: {
  barbers: AnalyticsBarberInput[]
  appointments: AnalyticsAppointmentInput[]
  blockedSlots?: AnalyticsBlockedSlotInput[]
  services: AnalyticsServiceInput[]
  effectiveHoursMap: Map<string, EffectiveWorkHours>
  dates: string[]
  globalDefaultCommissionPercent: number | null | undefined
  firstCompletedByClientId?: Map<number, string>
  rangeStartIso?: string
}): AnalyticsResult {
  const {
    barbers,
    appointments,
    blockedSlots = [],
    services,
    effectiveHoursMap,
    dates,
    globalDefaultCommissionPercent,
    firstCompletedByClientId,
    rangeStartIso,
  } = input

  const serviceById = new Map(services.map((s) => [s.id, s]))

  const barberAccum = new Map<
    number,
    {
      barber: AnalyticsBarberInput
      commissionPercent: number
      completedCount: number
      expectedCount: number
      noShowCount: number
      cancelledCount: number
      workedDays: number
      scheduledMinutes: number
      bookedMinutes: number
      actualRevenue: number
      expectedRevenue: number
    }
  >()

  for (const barber of barbers) {
    let workedDays = 0
    let scheduledMinutes = 0
    for (const d of dates) {
      const eff = effectiveHoursMap.get(scheduleKey(barber.id, d))
      if (eff?.isWorking && eff.startTime && eff.endTime) {
        const mins = timeToMinutes(eff.endTime) - timeToMinutes(eff.startTime)
        if (mins > 0) {
          workedDays += 1
          const workStartMs = kyivDateTimeToUtc(d, eff.startTime).getTime()
          const workEndMs = kyivDateTimeToUtc(d, eff.endTime).getTime()
          let dayCap = mins
          for (const blk of blockedSlots) {
            if (extractRelationshipId(blk.barber) !== barber.id) continue
            const bStart = Math.max(new Date(blk.startTime).getTime(), workStartMs)
            const bEnd = Math.min(new Date(blk.endTime).getTime(), workEndMs)
            if (bEnd > bStart) {
              dayCap -= (bEnd - bStart) / 60_000
            }
          }
          scheduledMinutes += Math.max(0, Math.round(dayCap))
        }
      }
    }

    barberAccum.set(barber.id, {
      barber,
      commissionPercent: resolveBarberCommissionPercent(
        barber.commissionPercent,
        globalDefaultCommissionPercent,
      ),
      completedCount: 0,
      expectedCount: 0,
      noShowCount: 0,
      cancelledCount: 0,
      workedDays,
      scheduledMinutes,
      bookedMinutes: 0,
      actualRevenue: 0,
      expectedRevenue: 0,
    })
  }

  const dailyMap = new Map<string, AnalyticsDailyPoint>(
    dates.map((d) => [
      d,
      { date: d, actualRevenue: 0, expectedRevenue: 0, completedCount: 0, expectedCount: 0 },
    ]),
  )
  const serviceStats = new Map<number, AnalyticsTopService>()
  const periodClientIds = new Set<number>()

  for (const appt of appointments) {
    const bId = extractRelationshipId(appt.barber)
    if (bId === null) continue
    const row = barberAccum.get(bId)
    if (!row) continue

    const serviceIds = extractAppointmentServiceIds(appt)
    const fallbackPrice = serviceIds.reduce(
      (sum, id) => sum + (serviceById.get(id)?.price ?? 0),
      0,
    )
    const price = typeof appt.price === 'number' ? appt.price : fallbackPrice
    const bufferMins = Math.max(0, row.barber.bufferMinutes ?? 0)
    const durationMins =
      Math.max(
        0,
        Math.round((new Date(appt.endTime).getTime() - new Date(appt.startTime).getTime()) / 60_000),
      ) + bufferMins
    const localDate = getKyivDateString(new Date(appt.startTime))
    const dailyPoint = dailyMap.get(localDate)

    if (appt.status === 'completed') {
      row.completedCount += 1
      row.actualRevenue += price
      row.bookedMinutes += durationMins
      if (dailyPoint) {
        dailyPoint.actualRevenue += price
        dailyPoint.completedCount += 1
      }

      const clientId = extractRelationshipId(appt.client)
      if (clientId !== null) {
        periodClientIds.add(clientId)
      }

      // Attribute service revenue proportionally if multi-service, or split by catalog price
      const totalCatalog = serviceIds.reduce(
        (sum, id) => sum + (serviceById.get(id)?.price ?? 0),
        0,
      )
      for (const sId of serviceIds) {
        const svc = serviceById.get(sId)
        if (!svc) continue
        const share =
          serviceIds.length === 1
            ? price
            : totalCatalog > 0
              ? Math.round((price * svc.price) / totalCatalog)
              : Math.round(price / serviceIds.length)
        const existing = serviceStats.get(sId)
        if (existing) {
          existing.count += 1
          existing.revenue += share
        } else {
          serviceStats.set(sId, {
            serviceId: sId,
            title: svc.title,
            count: 1,
            revenue: share,
          })
        }
      }
    } else if (appt.status === 'confirmed' || appt.status === 'pending') {
      row.expectedCount += 1
      row.expectedRevenue += price
      row.bookedMinutes += durationMins
      if (dailyPoint) {
        dailyPoint.expectedRevenue += price
        dailyPoint.expectedCount += 1
      }
    } else if (appt.status === 'no_show') {
      row.noShowCount += 1
    } else if (appt.status === 'cancelled') {
      row.cancelledCount += 1
    }
  }

  let newClientsCount = 0
  let returningClientsCount = 0
  if (firstCompletedByClientId && rangeStartIso) {
    const rangeStartMs = new Date(rangeStartIso).getTime()
    for (const cId of periodClientIds) {
      const firstIso = firstCompletedByClientId.get(cId)
      if (!firstIso || new Date(firstIso).getTime() >= rangeStartMs) {
        newClientsCount += 1
      } else {
        returningClientsCount += 1
      }
    }
  } else {
    newClientsCount = periodClientIds.size
  }

  const barberRows: AnalyticsBarberRow[] = Array.from(barberAccum.values()).map((acc) => {
    const { barberShare, shopNetRevenue } = computeCommissionSplit(
      acc.actualRevenue,
      acc.commissionPercent,
    )
    return {
      barberId: acc.barber.id,
      name: acc.barber.name,
      photoUrl: acc.barber.photoUrl,
      completedCount: acc.completedCount,
      expectedCount: acc.expectedCount,
      noShowCount: acc.noShowCount,
      cancelledCount: acc.cancelledCount,
      workedDays: acc.workedDays,
      scheduledMinutes: acc.scheduledMinutes,
      bookedMinutes: acc.bookedMinutes,
      utilizationPercent: computeUtilizationPercent(acc.bookedMinutes, acc.scheduledMinutes),
      actualRevenue: acc.actualRevenue,
      expectedRevenue: acc.expectedRevenue,
      commissionPercent: acc.commissionPercent,
      barberShare,
      shopNetRevenue,
      averageCheck: acc.completedCount > 0 ? Math.round(acc.actualRevenue / acc.completedCount) : 0,
    }
  })

  const actualRevenue = barberRows.reduce((sum, r) => sum + r.actualRevenue, 0)
  const expectedRevenue = barberRows.reduce((sum, r) => sum + r.expectedRevenue, 0)
  const barberShare = barberRows.reduce((sum, r) => sum + r.barberShare, 0)
  const shopNetRevenue = barberRows.reduce((sum, r) => sum + r.shopNetRevenue, 0)
  const completedCount = barberRows.reduce((sum, r) => sum + r.completedCount, 0)
  const expectedCount = barberRows.reduce((sum, r) => sum + r.expectedCount, 0)
  const noShowCount = barberRows.reduce((sum, r) => sum + r.noShowCount, 0)
  const cancelledCount = barberRows.reduce((sum, r) => sum + r.cancelledCount, 0)
  const workedDays = barberRows.reduce((sum, r) => sum + r.workedDays, 0)
  const scheduledMinutes = barberRows.reduce((sum, r) => sum + r.scheduledMinutes, 0)
  const bookedMinutes = barberRows.reduce((sum, r) => sum + r.bookedMinutes, 0)

  return {
    summary: {
      actualRevenue,
      expectedRevenue,
      barberShare,
      shopNetRevenue,
      averageCheck: completedCount > 0 ? Math.round(actualRevenue / completedCount) : 0,
      completedCount,
      expectedCount,
      noShowCount,
      cancelledCount,
      workedDays,
      scheduledMinutes,
      utilizationPercent: computeUtilizationPercent(bookedMinutes, scheduledMinutes),
      newClientsCount,
      returningClientsCount,
    },
    barbers: barberRows,
    daily: Array.from(dailyMap.values()),
    topServices: Array.from(serviceStats.values()).sort((a, b) => b.revenue - a.revenue),
  }
}
