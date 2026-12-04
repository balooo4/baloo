import type { Payload } from 'payload'
import { describe, expect, it, vi } from 'vitest'

import { syncClientStats, upsertClientByPhone } from '../clients'

describe('upsertClientByPhone', () => {
  it('returns existing client found by normalized phone without creating a duplicate', async () => {
    const existingClient = {
      id: 42,
      name: 'Тарас',
      phone: '+380671112233',
      visitsCount: 3,
      noShowCount: 0,
    }
    const find = vi.fn().mockResolvedValue({ docs: [existingClient] })
    const create = vi.fn()
    const payload = { find, create } as unknown as Payload

    const result = await upsertClientByPhone(payload, {
      name: 'Тарас Новий',
      phone: '067 111 22 33',
    })

    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'clients',
        where: { phone: { equals: '+380671112233' } },
      }),
    )
    expect(create).not.toHaveBeenCalled()
    expect(result).toBe(existingClient)
  })

  it('creates a new client with normalized phone when none exists', async () => {
    const createdClient = {
      id: 7,
      name: 'Олег',
      phone: '+380501234567',
      visitsCount: 0,
      noShowCount: 0,
    }
    const find = vi.fn().mockResolvedValue({ docs: [] })
    const create = vi.fn().mockResolvedValue(createdClient)
    const payload = { find, create } as unknown as Payload

    const result = await upsertClientByPhone(payload, {
      name: '  Олег  ',
      phone: '0501234567',
    })

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'clients',
        data: {
          name: 'Олег',
          phone: '+380501234567',
          visitsCount: 0,
          noShowCount: 0,
        },
      }),
    )
    expect(result).toBe(createdClient)
  })
})

describe('syncClientStats', () => {
  it('computes visitsCount, noShowCount, and latest visit timestamp while ignoring cancelled appointments', async () => {
    const find = vi.fn().mockResolvedValue({
      docs: [
        { status: 'completed', startTime: '2026-11-01T10:00:00.000Z' },
        { status: 'confirmed', startTime: '2026-12-05T14:00:00.000Z' },
        { status: 'pending', startTime: '2026-12-01T09:00:00.000Z' },
        { status: 'no_show', startTime: '2026-12-10T12:00:00.000Z' },
        { status: 'cancelled', startTime: '2026-12-20T12:00:00.000Z' },
      ],
    })
    const update = vi.fn().mockResolvedValue({})
    const payload = { find, update } as unknown as Payload

    await syncClientStats(payload, 42)

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'clients',
        id: 42,
        data: {
          visitsCount: 3,
          noShowCount: 1,
          lastVisitAt: '2026-12-05T14:00:00.000Z',
        },
      }),
    )
  })

  it('sets lastVisitAt to null when client has no active or completed visits', async () => {
    const find = vi.fn().mockResolvedValue({
      docs: [{ status: 'cancelled', startTime: '2026-12-20T12:00:00.000Z' }],
    })
    const update = vi.fn().mockResolvedValue({})
    const payload = { find, update } as unknown as Payload

    await syncClientStats(payload, 99)

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'clients',
        id: 99,
        data: {
          visitsCount: 0,
          noShowCount: 0,
          lastVisitAt: null,
        },
      }),
    )
  })
})
