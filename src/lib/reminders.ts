import type { Payload } from 'payload'

import { extractRelationshipId } from './booking'
import { extractAppointmentServiceIds } from './pricing'
import { formatClientReminderMessage, sendTelegramMessage } from './telegram'
import type { Barber, Client, Service } from '@/payload-types'

/**
 * Finds upcoming `pending`/`confirmed` appointments starting within `windowMinutes`
 * (default 120 = 2 hours) whose linked Client has a `telegramChatId` and hasn't
 * received a reminder yet, sends the reminder, and marks `reminderSent: true`.
 */
export async function sendUpcomingAppointmentReminders(
  payload: Payload,
  { windowMinutes = 120, now = new Date() }: { windowMinutes?: number; now?: Date } = {},
): Promise<number> {
  const nowIso = now.toISOString()
  const horizonIso = new Date(now.getTime() + windowMinutes * 60_000).toISOString()

  const upcoming = await payload.find({
    collection: 'appointments',
    where: {
      and: [
        { status: { in: ['pending', 'confirmed'] } },
        { reminderSent: { not_equals: true } },
        { startTime: { greater_than_equal: nowIso } },
        { startTime: { less_than_equal: horizonIso } },
      ],
    },
    limit: 100,
    depth: 1,
    overrideAccess: true,
  })

  let sentCount = 0

  for (const appt of upcoming.docs) {
    const clientObj =
      appt.client && typeof appt.client === 'object' ? (appt.client as Client) : null
    const clientId = extractRelationshipId(appt.client)
    let chatId = clientObj?.telegramChatId?.trim() || null

    if (!chatId && clientId) {
      const clientDoc = await payload
        .findByID({
          collection: 'clients',
          id: clientId,
          depth: 0,
          overrideAccess: true,
        })
        .catch(() => null)
      chatId = clientDoc?.telegramChatId?.trim() || null
    }

    if (!chatId) continue

    const barberName =
      appt.barber && typeof appt.barber === 'object'
        ? (appt.barber as Barber).name
        : 'Майстер'

    const serviceTitles: string[] = []
    if (Array.isArray(appt.services) && appt.services.length > 0) {
      for (const s of appt.services) {
        if (s && typeof s === 'object' && 'title' in s) {
          serviceTitles.push((s as Service).title)
        }
      }
    }
    if (serviceTitles.length === 0 && appt.service && typeof appt.service === 'object') {
      serviceTitles.push((appt.service as Service).title)
    }
    if (serviceTitles.length === 0) {
      const ids = extractAppointmentServiceIds(appt)
      if (ids.length > 0) {
        const svcs = await payload.find({
          collection: 'services',
          where: { id: { in: ids } },
          limit: ids.length,
          depth: 0,
          overrideAccess: true,
        })
        for (const s of svcs.docs) serviceTitles.push(s.title)
      }
    }

    const msg = formatClientReminderMessage({
      barberName,
      serviceTitles,
      servicePrice: typeof appt.price === 'number' ? appt.price : 0,
      startTimeIso: appt.startTime,
      endTimeIso: appt.endTime,
    })

    const ok = await sendTelegramMessage(chatId, msg)
    if (ok) {
      await payload.update({
        collection: 'appointments',
        id: appt.id,
        data: { reminderSent: true },
        overrideAccess: true,
      })
      sentCount += 1
    }
  }

  return sentCount
}
