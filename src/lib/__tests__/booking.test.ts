import type { Payload } from 'payload'
import { describe, expect, it, vi } from 'vitest'

import { kyivDateTimeToUtc } from '../availability'
import { computeBufferedConflictStartIso, findBarberConflicts } from '../booking'

describe('computeBufferedConflictStartIso', () => {
  it('returns startTimeIso unchanged when bufferMinutes is 0 or null', () => {
    const startIso = '2026-12-04T10:00:00.000Z'
    expect(computeBufferedConflictStartIso(startIso, 0)).toBe(startIso)
    expect(computeBufferedConflictStartIso(startIso, null)).toBe(startIso)
    expect(computeBufferedConflictStartIso(startIso, undefined)).toBe(startIso)
  })

  it('shifts startTimeIso backwards by bufferMinutes', () => {
    const startIso = kyivDateTimeToUtc('2026-12-04', '11:00').toISOString()
    const expected = kyivDateTimeToUtc('2026-12-04', '10:45').toISOString()
    expect(computeBufferedConflictStartIso(startIso, 15)).toBe(expected)
  })
})

describe('findBarberConflicts with bufferMinutes', () => {
  it('queries appointments with buffered endTime threshold and blocked-slots without buffer', async () => {
    const findMock = vi.fn().mockResolvedValue({ totalDocs: 0 })
    const fakePayload = { find: findMock } as unknown as Payload

    const startIso = kyivDateTimeToUtc('2026-12-04', '11:00').toISOString()
    const endIso = kyivDateTimeToUtc('2026-12-04', '11:45').toISOString()

    await findBarberConflicts(fakePayload, {
      barberId: 7,
      startTimeIso: startIso,
      endTimeIso: endIso,
      bufferMinutes: 15,
    })

    expect(findMock).toHaveBeenCalledTimes(2)
    const apptCall = findMock.mock.calls[0][0]
    const blockedCall = findMock.mock.calls[1][0]

    expect(apptCall.collection).toBe('appointments')
    expect(apptCall.where.and).toContainEqual({
      endTime: { greater_than: kyivDateTimeToUtc('2026-12-04', '10:45').toISOString() },
    })

    expect(blockedCall.collection).toBe('blocked-slots')
    expect(blockedCall.where.and).toContainEqual({
      endTime: { greater_than: startIso },
    })
  })
})
