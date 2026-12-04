import { formatKyivTime, SHOP_TIMEZONE } from './availability'
import { TIME_REGEX, timeToMinutes } from '@/utilities/time'

export function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export type NewAppointmentNotificationInput = {
  appointmentId: number
  telegramChatId: string
  serviceTitle?: string
  serviceTitles?: string[]
  servicePrice: number
  startTimeIso: string
  endTimeIso: string
  clientName: string
  clientPhone: string
  clientTelegram?: string | null
}

const kyivDateFormatter = new Intl.DateTimeFormat('uk-UA', {
  timeZone: SHOP_TIMEZONE,
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

export function formatNewAppointmentMessage(
  input: Omit<NewAppointmentNotificationInput, 'appointmentId' | 'telegramChatId'>,
): string {
  const startDate = new Date(input.startTimeIso)
  const endDate = new Date(input.endTimeIso)
  const dateLabel = kyivDateFormatter.format(startDate)
  const timeRange = `${formatKyivTime(startDate)}–${formatKyivTime(endDate)}`
  const priceLabel = `${new Intl.NumberFormat('uk-UA').format(input.servicePrice)} грн`
  const servicesLabel =
    input.serviceTitles && input.serviceTitles.length > 0
      ? input.serviceTitles.join(' + ')
      : input.serviceTitle || 'Послуга'

  const lines = [
    '💈 <b>Новий запис!</b>',
    '',
    `✂️ <b>Послуги:</b> ${escapeHtml(servicesLabel)} (${priceLabel})`,
    `📅 <b>Дата:</b> ${escapeHtml(dateLabel)}`,
    `🕒 <b>Час:</b> ${escapeHtml(timeRange)}`,
    `👤 <b>Клієнт:</b> ${escapeHtml(input.clientName)}`,
    `📞 <b>Телефон:</b> ${escapeHtml(input.clientPhone)}`,
  ]

  if (input.clientTelegram?.trim()) {
    lines.push(`✈️ <b>Telegram:</b> ${escapeHtml(input.clientTelegram.trim())}`)
  }

  return lines.join('\n')
}

export function formatClientReminderMessage(input: {
  barberName: string
  serviceTitles: string[]
  servicePrice: number
  startTimeIso: string
  endTimeIso: string
}): string {
  const startDate = new Date(input.startTimeIso)
  const endDate = new Date(input.endTimeIso)
  const dateLabel = kyivDateFormatter.format(startDate)
  const timeRange = `${formatKyivTime(startDate)}–${formatKyivTime(endDate)}`
  const priceLabel = `${new Intl.NumberFormat('uk-UA').format(input.servicePrice)} грн`
  const servicesLabel =
    input.serviceTitles.length > 0 ? input.serviceTitles.join(' + ') : 'Послуга'

  return [
    '⏰ <b>Нагадування про візит до Baloo Barbers!</b>',
    '',
    `📅 <b>Дата:</b> ${escapeHtml(dateLabel)}`,
    `🕒 <b>Час:</b> ${escapeHtml(timeRange)}`,
    `💈 <b>Майстер:</b> ${escapeHtml(input.barberName)}`,
    `✂️ <b>Послуги:</b> ${escapeHtml(servicesLabel)} (${priceLabel})`,
    '',
    'Чекаємо на вас!',
  ].join('\n')
}

/**
 * Parses `"HH:mm-HH:mm"` (supporting `-`, `–`, `—` and optional spaces).
 * Returns normalized 24h `"HH:mm"` strings or `null` if invalid.
 */
export function parseBlockTimeRange(
  raw: string,
): { startTime: string; endTime: string } | null {
  const match = raw.trim().match(/^(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})$/)
  if (!match) return null

  const normalize = (t: string) => {
    const [h, m] = t.split(':')
    return `${h.padStart(2, '0')}:${m}`
  }

  const startTime = normalize(match[1])
  const endTime = normalize(match[2])

  if (!TIME_REGEX.test(startTime) || !TIME_REGEX.test(endTime)) return null
  if (timeToMinutes(endTime) <= timeToMinutes(startTime)) return null

  return { startTime, endTime }
}

export async function sendTelegramMessage(
  chatId: string,
  text: string,
  replyMarkup?: unknown,
): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim()
  if (!token) {
    console.warn('[telegram] TELEGRAM_BOT_TOKEN is not set; skipping message.')
    return false
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      }),
    })

    if (!res.ok) {
      const errBody = await res.text().catch(() => '')
      console.warn(`[telegram] sendMessage failed (${res.status}): ${errBody}`)
      return false
    }
    return true
  } catch (err) {
    console.warn('[telegram] Failed to send Telegram message:', err)
    return false
  }
}

export async function notifyBarberNewAppointment(
  input: NewAppointmentNotificationInput,
): Promise<void> {
  const text = formatNewAppointmentMessage(input)
  await sendTelegramMessage(input.telegramChatId, text, {
    inline_keyboard: [
      [
        { text: '✅ Підтвердити', callback_data: `appt:confirm:${input.appointmentId}` },
        { text: '❌ Скасувати', callback_data: `appt:cancel:${input.appointmentId}` },
      ],
      [{ text: '✅ Завершено', callback_data: `appt:complete:${input.appointmentId}` }],
    ],
  })
}
