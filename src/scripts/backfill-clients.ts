import '../bot/env'

import configPromise from '@payload-config'
import { getPayload } from 'payload'

import { syncClientStats, upsertClientByPhone } from '@/lib/clients'

async function main() {
  const payload = await getPayload({ config: configPromise })

  let lastId = 0
  let scanned = 0
  let linked = 0
  let skipped = 0
  const touchedClientIds = new Set<number>()

  while (true) {
    const batch = await payload.find({
      collection: 'appointments',
      where: {
        and: [{ client: { exists: false } }, { id: { greater_than: lastId } }],
      },
      sort: 'id',
      limit: 100,
      depth: 0,
      overrideAccess: true,
    })

    if (batch.docs.length === 0) break

    for (const appt of batch.docs) {
      lastId = appt.id
      scanned += 1

      const name = typeof appt.clientName === 'string' ? appt.clientName.trim() : ''
      const phone = typeof appt.clientPhone === 'string' ? appt.clientPhone.trim() : ''
      if (!name || !phone) {
        skipped += 1
        console.warn(`[backfill-clients] Skipped appointment #${appt.id}: missing clientName/clientPhone`)
        continue
      }

      const client = await upsertClientByPhone(payload, { name, phone })

      await payload.update({
        collection: 'appointments',
        id: appt.id,
        overrideAccess: true,
        context: {
          skipAppointmentValidation: true,
          skipClientSync: true,
        },
        data: {
          client: client.id,
        },
      })

      touchedClientIds.add(client.id)
      linked += 1
    }
  }

  for (const clientId of touchedClientIds) {
    await syncClientStats(payload, clientId)
  }

  console.log(
    `[backfill-clients] Done. Scanned: ${scanned}, Linked: ${linked}, Skipped: ${skipped}, Clients synced: ${touchedClientIds.size}`,
  )
  process.exit(0)
}

main().catch((err) => {
  console.error('[backfill-clients] Failed:', err)
  process.exit(1)
})
