import './env'

import configPromise from '@payload-config'
import { getPayload } from 'payload'

import { sendUpcomingAppointmentReminders } from '@/lib/reminders'

import { createBalooBot } from './create-bot'

async function main() {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim()
  if (!token) {
    console.error('[bot] TELEGRAM_BOT_TOKEN is not set in .env. Exiting.')
    process.exit(1)
  }

  const payload = await getPayload({ config: configPromise })
  const bot = createBalooBot(payload, token)

  // Check upcoming client reminders every 5 minutes while bot is running
  const reminderTimer = setInterval(() => {
    void sendUpcomingAppointmentReminders(payload).catch((err) => {
      console.warn('[bot] Reminder sweep failed:', err)
    })
  }, 5 * 60_000)

  console.log('[bot] Baloo Barber Bot starting in long-polling mode...')
  try {
    await bot.start()
  } finally {
    clearInterval(reminderTimer)
  }
}

main().catch((err) => {
  console.error('[bot] Fatal error:', err)
  process.exit(1)
})
