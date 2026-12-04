import type { Payload, PayloadRequest } from 'payload'

import type { Client } from '@/payload-types'

import { normalizePhone } from './phone'

export async function upsertClientByPhone(
  payload: Payload,
  {
    name,
    phone,
    req,
  }: {
    name: string
    phone: string
    req?: PayloadRequest
  },
): Promise<Client> {
  const normalizedPhone = normalizePhone(phone)
  const existing = await payload.find({
    collection: 'clients',
    where: { phone: { equals: normalizedPhone } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
    req,
  })

  if (existing.docs[0]) {
    return existing.docs[0]
  }

  return payload.create({
    collection: 'clients',
    overrideAccess: true,
    req,
    data: {
      name: name.trim(),
      phone: normalizedPhone,
      visitsCount: 0,
      noShowCount: 0,
    },
  })
}

export async function syncClientStats(
  payload: Payload,
  clientId: number,
  req?: PayloadRequest,
): Promise<void> {
  const appts = await payload.find({
    collection: 'appointments',
    where: { client: { equals: clientId } },
    limit: 1000,
    depth: 0,
    overrideAccess: true,
    req,
  })

  let visitsCount = 0
  let noShowCount = 0
  let latestMs: number | null = null

  for (const appt of appts.docs) {
    if (appt.status === 'no_show') {
      noShowCount += 1
    } else if (appt.status === 'pending' || appt.status === 'confirmed' || appt.status === 'completed') {
      visitsCount += 1
      const t = new Date(appt.startTime).getTime()
      if (Number.isFinite(t) && (latestMs === null || t > latestMs)) {
        latestMs = t
      }
    }
  }

  await payload.update({
    collection: 'clients',
    id: clientId,
    overrideAccess: true,
    req,
    context: { ...(req?.context ?? {}), skipClientSync: true },
    data: {
      visitsCount,
      noShowCount,
      lastVisitAt: latestMs !== null ? new Date(latestMs).toISOString() : null,
    },
  })
}
