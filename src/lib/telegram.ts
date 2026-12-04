import { formatKyivTime, SHOP_TIMEZONE } from './availability'
import { TIME_REGEX, timeToMinutes } from '@/utilities/time'

export function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export type AppointmentTelegramStatus =
  | 'pending'
  | 'confirmed'
  | 'completed'
  | 'no_show'
  | 'cancelled'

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
  status?: AppointmentTelegramStatus
}

const kyivDateFormatter = new Intl.DateTimeFormat('uk-UA', {
  timeZone: SHOP_TIMEZONE,
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

const STATUS_LINES: Record<AppointmentTelegramStatus, string | null> = {
  pending: null,
  confirmed: '✅ Підтверджено',
  completed: '✅ Завершено',
  no_show: "🚫 Не з'явився",
  cancelled: '❌ Скасовано',
}

export function buildBarberAppointmentKeyboard(
  appointmentId: number,
  status: AppointmentTelegramStatus,
): { inline_keyboard: Array<Array<{ text: string; callback_data: string }>> } {
  if (status === 'pending') {
    return {
      inline_keyboard: [
        [
          { text: '✅ Підтвердити', callback_data: `appt:confirm:${appointmentId}` },
          { text: '❌ Скасувати', callback_data: `appt:cancel:${appointmentId}` },
        ],
        [{ text: '✅ Завершено', callback_data: `appt:complete:${appointmentId}` }],
      ],
    }
  }

  if (status === 'confirmed') {
    return {
      inline_keyboard: [
        [
          { text: '✅ Завершено', callback_data: `appt:complete:${appointmentId}` },
          { text: '❌ Скасувати', callback_data: `appt:cancel:${appointmentId}` },
        ],
      ],
    }
  }

  return { inline_keyboard: [] }
}

export function formatBarberAppointmentMessage(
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

  const statusText = input.status ? STATUS_LINES[input.status] : null
  if (statusText) {
    lines.push('', `<b>Статус:</b> ${statusText}`)
  }

  return lines.join('\n')
}

export function formatNewAppointmentMessage(
  input: Omit<NewAppointmentNotificationInput, 'appointmentId' | 'telegramChatId'>,
): string {
  return formatBarberAppointmentMessage(input)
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

export async function sendTelegramMessageWithResult(
  chatId: string,
  text: string,
  replyMarkup?: unknown,
): Promise<{ ok: boolean; messageId: number | null }> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim()
  if (!token) {
    console.warn('[telegram] TELEGRAM_BOT_TOKEN is not set; skipping message.')
    return { ok: false, messageId: null }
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
      return { ok: false, messageId: null }
    }

    const json = (await res.json().catch(() => null)) as {
      ok?: boolean
      result?: { message_id?: number }
    } | null
    const messageId =
      typeof json?.result?.message_id === 'number' ? json.result.message_id : null
    return { ok: true, messageId }
  } catch (err) {
    console.warn('[telegram] Failed to send Telegram message:', err)
    return { ok: false, messageId: null }
  }
}

export async function sendTelegramMessage(
  chatId: string,
  text: string,
  replyMarkup?: unknown,
): Promise<boolean> {
  const { ok } = await sendTelegramMessageWithResult(chatId, text, replyMarkup)
  return ok
}

export async function editTelegramMessage(
  chatId: string,
  messageId: number,
  text: string,
  replyMarkup?: unknown,
): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim()
  if (!token) {
    console.warn('[telegram] TELEGRAM_BOT_TOKEN is not set; skipping edit.')
    return false
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/editMessageText`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        message_id: messageId,
        text,
        parse_mode: 'HTML',
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      }),
    })

    if (!res.ok) {
      const errBody = await res.text().catch(() => '')
      console.warn(`[telegram] editMessageText failed (${res.status}): ${errBody}`)
      return false
    }
    return true
  } catch (err) {
    console.warn('[telegram] Failed to edit Telegram message:', err)
    return false
  }
}

export async function notifyBarberNewAppointment(
  input: NewAppointmentNotificationInput,
): Promise<{ chatId: string; messageId: number } | null> {
  const text = formatBarberAppointmentMessage({ ...input, status: input.status ?? 'pending' })
  const keyboard = buildBarberAppointmentKeyboard(
    input.appointmentId,
    input.status ?? 'pending',
  )
  const { ok, messageId } = await sendTelegramMessageWithResult(
    input.telegramChatId,
    text,
    keyboard,
  )
  if (!ok || messageId === null) return null
  return { chatId: input.telegramChatId, messageId }
}

export async function syncBarberAppointmentTelegramMessage(
  input: NewAppointmentNotificationInput & {
    telegramMessageId: number
    status: AppointmentTelegramStatus
  },
): Promise<boolean> {
  const text = formatBarberAppointmentMessage(input)
  const keyboard = buildBarberAppointmentKeyboard(input.appointmentId, input.status)
  return editTelegramMessage(input.telegramChatId, input.telegramMessageId, text, keyboard)
}

export type OrderTelegramStatus = 'new' | 'confirmed' | 'completed' | 'cancelled'

export type OrderTelegramInput = {
  orderId: number
  orderNumber: string
  telegramChatId: string
  status: OrderTelegramStatus
  deliveryType: 'pickup' | 'nova_poshta'
  deliveryAddress?: string | null
  items: Array<{
    productTitle: string
    quantity: number
    unitPrice: number
    lineTotal: number
  }>
  totalAmount: number
  customerName: string
  customerPhone: string
  comment?: string | null
}

const ORDER_STATUS_LINES: Record<OrderTelegramStatus, string | null> = {
  new: null,
  confirmed: '✅ Підтверджено',
  completed: '📦 Видано',
  cancelled: '❌ Скасовано',
}

export function buildAdminOrderKeyboard(
  orderId: number,
  status: OrderTelegramStatus,
): { inline_keyboard: Array<Array<{ text: string; callback_data: string }>> } {
  if (status === 'new') {
    return {
      inline_keyboard: [
        [
          { text: '✅ Підтвердити', callback_data: `order:confirm:${orderId}` },
          { text: '📦 Видано', callback_data: `order:complete:${orderId}` },
        ],
        [{ text: '❌ Скасувати', callback_data: `order:cancel:${orderId}` }],
      ],
    }
  }

  if (status === 'confirmed') {
    return {
      inline_keyboard: [
        [
          { text: '📦 Видано', callback_data: `order:complete:${orderId}` },
          { text: '❌ Скасувати', callback_data: `order:cancel:${orderId}` },
        ],
      ],
    }
  }

  return { inline_keyboard: [] }
}

export function formatAdminOrderMessage(
  input: Omit<OrderTelegramInput, 'orderId' | 'telegramChatId'>,
): string {
  const uah = new Intl.NumberFormat('uk-UA')
  const itemLines = input.items.map(
    (item) =>
      `• ${escapeHtml(item.productTitle)} × ${item.quantity} = ${uah.format(item.lineTotal)} грн`,
  )
  const deliveryLine =
    input.deliveryType === 'nova_poshta'
      ? `🚚 <b>Доставка:</b> Нова Пошта — ${escapeHtml(input.deliveryAddress?.trim() || '—')}`
      : '💈 <b>Доставка:</b> Самовивіз у барбершопі'

  const lines = [
    `🛒 <b>Замовлення ${escapeHtml(input.orderNumber)}</b>`,
    '',
    ...itemLines,
    '',
    `💰 <b>Разом:</b> ${uah.format(input.totalAmount)} грн`,
    deliveryLine,
    `👤 <b>Клієнт:</b> ${escapeHtml(input.customerName)}`,
    `📞 <b>Телефон:</b> ${escapeHtml(input.customerPhone)}`,
  ]

  if (input.comment?.trim()) {
    lines.push(`💬 <b>Коментар:</b> ${escapeHtml(input.comment.trim())}`)
  }

  const statusText = ORDER_STATUS_LINES[input.status]
  if (statusText) {
    lines.push('', `<b>Статус:</b> ${statusText}`)
  }

  return lines.join('\n')
}

export async function notifyAdminNewOrder(
  input: OrderTelegramInput,
): Promise<{ chatId: string; messageId: number } | null> {
  const text = formatAdminOrderMessage(input)
  const keyboard = buildAdminOrderKeyboard(input.orderId, input.status)
  const { ok, messageId } = await sendTelegramMessageWithResult(
    input.telegramChatId,
    text,
    keyboard,
  )
  if (!ok || messageId === null) return null
  return { chatId: input.telegramChatId, messageId }
}

export async function syncAdminOrderTelegramMessage(
  input: OrderTelegramInput & { telegramMessageId: number },
): Promise<boolean> {
  const text = formatAdminOrderMessage(input)
  const keyboard = buildAdminOrderKeyboard(input.orderId, input.status)
  return editTelegramMessage(input.telegramChatId, input.telegramMessageId, text, keyboard)
}
