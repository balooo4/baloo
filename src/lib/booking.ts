import { sql } from '@payloadcms/db-postgres/drizzle'
import type { Payload, PayloadRequest, Where } from 'payload'

import {
  getKyivDateString,
  getKyivDayOfWeek,
  kyivDateTimeToUtc,
  type WorkingHoursEntry,
} from './availability'

export function extractRelationshipId(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value)) return value
  if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value)
  if (value && typeof value === 'object' && 'id' in value) {
    return extractRelationshipId((value as { id: unknown }).id)
  }
  return null
}

/**
 * Acquires a PostgreSQL transaction-scoped advisory lock for `barberId`
 * so concurrent bookings for the same barber are serialized.
 */
export async function acquireBarberLock(req: PayloadRequest, barberId: number): Promise<void> {
  if (!req.transactionID) {
    req.payload.logger.warn('acquireBarberLock: missing req.transactionID')
    return
  }

  const dbAdapter = req.payload.db as {
    sessions?: Record<string, { db?: { execute: (query: unknown) => Promise<unknown> } }>
  }
  const sessionDb = dbAdapter.sessions?.[String(req.transactionID)]?.db
  if (!sessionDb) {
    req.payload.logger.warn(`acquireBarberLock: missing sessionDb for ${String(req.transactionID)}`)
    return
  }

  await sessionDb.execute(sql`SELECT pg_advisory_xact_lock(${barberId})`)
}

export type ConflictCheckParams = {
  barberId: number
  startTimeIso: string
  endTimeIso: string
  bufferMinutes?: number | null
  excludeAppointmentId?: number
  req?: PayloadRequest
}

/**
 * Shifts `startTimeIso` backwards by `bufferMinutes` so existing active appointments
 * whose post-visit buffer `[endTime, endTime + buffer)` overlaps `[startTime, endTime)`
 * are detected by `endTime > bufferedStart`.
 */
export function computeBufferedConflictStartIso(
  startTimeIso: string,
  bufferMinutes?: number | null,
): string {
  const safeBuffer = typeof bufferMinutes === 'number' && bufferMinutes > 0 ? bufferMinutes : 0
  if (safeBuffer === 0) return startTimeIso
  return new Date(new Date(startTimeIso).getTime() - safeBuffer * 60_000).toISOString()
}

export async function findBarberConflicts(
  payload: Payload,
  {
    barberId,
    startTimeIso,
    endTimeIso,
    bufferMinutes,
    excludeAppointmentId,
    req,
  }: ConflictCheckParams,
): Promise<{ hasAppointmentConflict: boolean; hasBlockedConflict: boolean }> {
  const appointmentStartThresholdIso = computeBufferedConflictStartIso(startTimeIso, bufferMinutes)

  const appointmentWhere: Where = {
    and: [
      { barber: { equals: barberId } },
      { status: { in: ['pending', 'confirmed'] } },
      { startTime: { less_than: endTimeIso } },
      { endTime: { greater_than: appointmentStartThresholdIso } },
      ...(excludeAppointmentId ? [{ id: { not_equals: excludeAppointmentId } }] : []),
    ],
  }

  const blockedWhere: Where = {
    and: [
      { barber: { equals: barberId } },
      { startTime: { less_than: endTimeIso } },
      { endTime: { greater_than: startTimeIso } },
    ],
  }

  const [appointments, blocked] = await Promise.all([
    payload.find({
      collection: 'appointments',
      where: appointmentWhere,
      limit: 1,
      depth: 0,
      overrideAccess: true,
      req,
    }),
    payload.find({
      collection: 'blocked-slots',
      where: blockedWhere,
      limit: 1,
      depth: 0,
      overrideAccess: true,
      req,
    }),
  ])

  return {
    hasAppointmentConflict: appointments.totalDocs > 0,
    hasBlockedConflict: blocked.totalDocs > 0,
  }
}

/**
 * Verifies that `[startTimeUtc, endTimeUtc)` fits inside the barber's
 * `Europe/Kyiv` working hours for that calendar day.
 */
export function isWithinBarberWorkingHours(
  workingHours: WorkingHoursEntry[] | null | undefined,
  startTimeUtc: Date,
  endTimeUtc: Date,
): boolean {
  if (!workingHours?.length) return false

  const kyivDate = getKyivDateString(startTimeUtc)
  const dayOfWeek = getKyivDayOfWeek(kyivDate)
  const daySchedule = workingHours.find((row) => row.dayOfWeek === dayOfWeek)

  if (!daySchedule?.isWorking || !daySchedule.startTime || !daySchedule.endTime) {
    return false
  }

  const workStartMs = kyivDateTimeToUtc(kyivDate, daySchedule.startTime).getTime()
  const workEndMs = kyivDateTimeToUtc(kyivDate, daySchedule.endTime).getTime()

  return startTimeUtc.getTime() >= workStartMs && endTimeUtc.getTime() <= workEndMs
}
