import { Bot, type Context, InlineKeyboard, Keyboard } from 'grammy'
import type { Payload } from 'payload'

import {
  formatKyivTime,
  getKyivDateString,
  getKyivDayRangeUtc,
  kyivDateTimeToUtc,
} from '@/lib/availability'
import { extractRelationshipId } from '@/lib/booking'
import { formatOrderNumber } from '@/lib/orders'
import { extractAppointmentServiceIds } from '@/lib/pricing'
import {
  buildAdminOrderKeyboard,
  buildBarberAppointmentKeyboard,
  escapeHtml,
  formatAdminOrderMessage,
  formatBarberAppointmentMessage,
  type OrderTelegramStatus,
  parseBlockTimeRange,
} from '@/lib/telegram'
import type { Barber, Order, Service } from '@/payload-types'

export type BarberContext = Context & {
  barber: Barber
}

const mainKeyboard = new Keyboard()
  .text('Сьогодні')
  .text('Завтра')
  .row()
  .text('Заблокувати час')
  .text('Розблокувати')
  .resized()

const pendingCustomBlock = new Map<number, string>()

function getKyivDateWithOffset(daysOffset: number): string {
  const todayStr = getKyivDateString(new Date())
  const [y, m, d] = todayStr.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + daysOffset, 12, 0, 0)).toISOString().slice(0, 10)
}

function formatKyivShortDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-')
  return `${d}.${m}.${y}`
}

async function sendSchedule(ctx: BarberContext, payload: Payload, daysOffset: number) {
  const dateStr = getKyivDateWithOffset(daysOffset)
  const { dayStartUtc, dayEndUtc } = getKyivDayRangeUtc(dateStr)
  const dayStartIso = dayStartUtc.toISOString()
  const dayEndIso = dayEndUtc.toISOString()

  const [appointmentsRes, blockedRes] = await Promise.all([
    payload.find({
      collection: 'appointments',
      where: {
        and: [
          { barber: { equals: ctx.barber.id } },
          { status: { in: ['pending', 'confirmed'] } },
          { startTime: { less_than: dayEndIso } },
          { endTime: { greater_than: dayStartIso } },
        ],
      },
      sort: 'startTime',
      limit: 100,
      depth: 1,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'blocked-slots',
      where: {
        and: [
          { barber: { equals: ctx.barber.id } },
          { startTime: { less_than: dayEndIso } },
          { endTime: { greater_than: dayStartIso } },
        ],
      },
      sort: 'startTime',
      limit: 100,
      depth: 0,
      overrideAccess: true,
    }),
  ])

  type TimelineItem = {
    startMs: number
    line: string
  }

  const items: TimelineItem[] = []

  for (const appt of appointmentsRes.docs) {
    const start = new Date(appt.startTime)
    const end = new Date(appt.endTime)
    const timeLabel = `${formatKyivTime(start)}–${formatKyivTime(end)}`
    const icon = appt.status === 'confirmed' ? '✅' : '⏳'

    const titles: string[] = []
    if (Array.isArray(appt.services) && appt.services.length > 0) {
      for (const s of appt.services) {
        if (s && typeof s === 'object' && 'title' in s) {
          titles.push((s as Service).title)
        }
      }
    }
    if (titles.length === 0 && appt.service && typeof appt.service === 'object') {
      titles.push((appt.service as Service).title)
    }
    const serviceLabel = titles.length > 0 ? titles.join(' + ') : 'Послуга'
    const tg = appt.clientTelegram ? ` (${escapeHtml(appt.clientTelegram)})` : ''
    items.push({
      startMs: start.getTime(),
      line: `${icon} <b>${timeLabel}</b> — ${escapeHtml(serviceLabel)}\n   👤 ${escapeHtml(appt.clientName)} · ${escapeHtml(appt.clientPhone)}${tg}`,
    })
  }

  for (const blk of blockedRes.docs) {
    const start = new Date(blk.startTime)
    const end = new Date(blk.endTime)
    const timeLabel = `${formatKyivTime(start)}–${formatKyivTime(end)}`
    const reason = blk.reason ? ` (${escapeHtml(blk.reason)})` : ''
    items.push({
      startMs: start.getTime(),
      line: `🚫 <b>${timeLabel}</b> — Заблоковано${reason}`,
    })
  }

  items.sort((a, b) => a.startMs - b.startMs)

  const title = daysOffset === 0 ? 'Сьогодні' : 'Завтра'
  const header = `📅 <b>${title}, ${formatKyivShortDate(dateStr)}</b>\n`

  if (items.length === 0) {
    await ctx.reply(`${header}\nЗаписів та блокувань на цей день немає.`, {
      parse_mode: 'HTML',
      reply_markup: mainKeyboard,
    })
    return
  }

  await ctx.reply(`${header}\n${items.map((i) => i.line).join('\n\n')}`, {
    parse_mode: 'HTML',
    reply_markup: mainKeyboard,
  })
}

async function startBlockFlow(ctx: BarberContext) {
  pendingCustomBlock.delete(ctx.barber.id)
  const keyboard = new InlineKeyboard()
    .text('Сьогодні', 'block:date:today')
    .text('Завтра', 'block:date:tomorrow')

  await ctx.reply('Оберіть день, який потрібно заблокувати:', {
    reply_markup: keyboard,
  })
}

async function sendUnblockList(ctx: BarberContext, payload: Payload) {
  const nowIso = new Date().toISOString()
  const blockedRes = await payload.find({
    collection: 'blocked-slots',
    where: {
      and: [{ barber: { equals: ctx.barber.id } }, { endTime: { greater_than: nowIso } }],
    },
    sort: 'startTime',
    limit: 20,
    depth: 0,
    overrideAccess: true,
  })

  if (blockedRes.docs.length === 0) {
    await ctx.reply('У вас немає активних блокувань часу.', {
      reply_markup: mainKeyboard,
    })
    return
  }

  const keyboard = new InlineKeyboard()
  for (const slot of blockedRes.docs) {
    const start = new Date(slot.startTime)
    const end = new Date(slot.endTime)
    const dateLabel = formatKyivShortDate(getKyivDateString(start))
    const timeLabel = `${formatKyivTime(start)}–${formatKyivTime(end)}`
    const reason = slot.reason ? ` · ${slot.reason}` : ''
    keyboard.text(`🗑 ${dateLabel} ${timeLabel}${reason}`, `unblock:${slot.id}`).row()
  }

  await ctx.reply('Оберіть блокування для видалення:', {
    reply_markup: keyboard,
  })
}

export function createBalooBot(payload: Payload, token: string): Bot<BarberContext> {
  const bot = new Bot<BarberContext>(token)

  // Client deep-link handler (/start appt_<id>) before barber-only middleware
  bot.use(async (ctx, next) => {
    const text = ctx.message?.text?.trim() ?? ''
    const match = text.match(/^\/start\s+appt_(\d+)$/)
    if (!match || !ctx.chat?.id) {
      await next()
      return
    }

    const appointmentId = Number(match[1])
    const chatId = String(ctx.chat.id)
    const appointment = await payload
      .findByID({
        collection: 'appointments',
        id: appointmentId,
        depth: 1,
        overrideAccess: true,
      })
      .catch(() => null)

    if (!appointment || appointment.status === 'cancelled') {
      await ctx.reply('На жаль, цей запис не знайдено або його вже скасовано.')
      return
    }

    const clientId = extractRelationshipId(appointment.client)
    if (clientId) {
      await payload
        .update({
          collection: 'clients',
          id: clientId,
          data: { telegramChatId: chatId },
          overrideAccess: true,
        })
        .catch(() => {})
    }

    const start = new Date(appointment.startTime)
    const end = new Date(appointment.endTime)
    const dateLabel = formatKyivShortDate(getKyivDateString(start))
    const timeLabel = `${formatKyivTime(start)}–${formatKyivTime(end)}`
    const barberName =
      appointment.barber && typeof appointment.barber === 'object'
        ? (appointment.barber as Barber).name
        : 'Майстер'

    const serviceTitles: string[] = []
    if (Array.isArray(appointment.services) && appointment.services.length > 0) {
      for (const s of appointment.services) {
        if (s && typeof s === 'object' && 'title' in s) {
          serviceTitles.push((s as Service).title)
        }
      }
    }
    if (serviceTitles.length === 0 && appointment.service && typeof appointment.service === 'object') {
      serviceTitles.push((appointment.service as Service).title)
    }
    if (serviceTitles.length === 0) {
      const ids = extractAppointmentServiceIds(appointment)
      if (ids.length > 0) {
        const res = await payload.find({
          collection: 'services',
          where: { id: { in: ids } },
          limit: ids.length,
          depth: 0,
          overrideAccess: true,
        })
        for (const s of res.docs) serviceTitles.push(s.title)
      }
    }

    const priceLine =
      typeof appointment.price === 'number'
        ? ` (${new Intl.NumberFormat('uk-UA').format(appointment.price)} грн)`
        : ''

    await ctx.reply(
      [
        '✅ <b>Нагадування увімкнено!</b>',
        '',
        `📅 <b>Дата:</b> ${dateLabel}`,
        `🕒 <b>Час:</b> ${timeLabel}`,
        `💈 <b>Майстер:</b> ${escapeHtml(barberName)}`,
        `✂️ <b>Послуги:</b> ${escapeHtml(serviceTitles.join(' + ') || 'Послуга')}${priceLine}`,
        '',
        'Ми нагадаємо вам за 2 години до початку візиту.',
      ].join('\n'),
      { parse_mode: 'HTML' },
    )
  })

  // Admin order status inline buttons (runs before barber-only middleware)
  bot.callbackQuery(/^order:(confirm|complete|cancel):(\d+)$/, async (ctx) => {
    const action = ctx.match[1] as 'confirm' | 'complete' | 'cancel'
    const orderId = Number(ctx.match[2])
    const chatId = ctx.chat?.id ? String(ctx.chat.id) : null

    const settings = await payload
      .findGlobal({
        slug: 'site-settings',
        depth: 0,
        overrideAccess: true,
      })
      .catch(() => null)

    const allowedChatId =
      settings?.ordersTelegramChatId?.trim() || process.env.TELEGRAM_ADMIN_CHAT_ID?.trim() || ''

    if (!chatId || (allowedChatId && chatId !== allowedChatId)) {
      await ctx.answerCallbackQuery({
        text: 'У вас немає доступу до керування замовленнями.',
        show_alert: true,
      })
      return
    }

    const order = await payload
      .findByID({
        collection: 'orders',
        id: orderId,
        depth: 0,
        overrideAccess: true,
      })
      .catch(() => null)

    if (!order) {
      await ctx.answerCallbackQuery({
        text: 'Замовлення не знайдено.',
        show_alert: true,
      })
      return
    }

    const nextStatus: OrderTelegramStatus =
      action === 'confirm' ? 'confirmed' : action === 'complete' ? 'completed' : 'cancelled'

    let updated: Order
    try {
      updated = await payload.update({
        collection: 'orders',
        id: orderId,
        data: { status: nextStatus },
        context: { skipTelegramSync: true },
        overrideAccess: true,
      })
    } catch (err) {
      console.warn('[bot] Failed to update order status:', err)
      await ctx.answerCallbackQuery({
        text: 'Не вдалося оновити статус замовлення.',
        show_alert: true,
      })
      return
    }

    const items = (updated.items ?? []).map((row) => ({
      productTitle: row.productTitle || 'Товар',
      quantity: row.quantity,
      unitPrice: row.unitPrice ?? 0,
      lineTotal: row.lineTotal ?? 0,
    }))

    const messageText = formatAdminOrderMessage({
      orderNumber: updated.orderNumber ?? formatOrderNumber(updated.id),
      status: nextStatus,
      deliveryType: updated.deliveryType,
      deliveryAddress: updated.deliveryAddress,
      items,
      totalAmount: updated.totalAmount ?? 0,
      customerName: updated.customerName,
      customerPhone: updated.customerPhone,
      comment: updated.comment,
    })

    await ctx.editMessageText(messageText, {
      parse_mode: 'HTML',
      reply_markup: buildAdminOrderKeyboard(orderId, nextStatus),
    })
    await ctx.answerCallbackQuery({
      text:
        action === 'confirm'
          ? 'Замовлення підтверджено'
          : action === 'complete'
            ? 'Замовлення видано'
            : 'Замовлення скасовано (залишок повернуто)',
    })
  })

  // Auth / onboarding middleware for barbers
  bot.use(async (ctx, next) => {
    const chatId = ctx.chat?.id ? String(ctx.chat.id) : null
    if (!chatId) return

    const res = await payload.find({
      collection: 'barbers',
      where: {
        and: [{ telegramChatId: { equals: chatId } }, { isActive: { equals: true } }],
      },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })

    const barber = res.docs[0]
    if (!barber) {
      if (ctx.callbackQuery) {
        await ctx.answerCallbackQuery({
          text: 'Профіль барбера не привʼязано.',
          show_alert: true,
        })
      }
      await ctx.reply(
        `Ваш Telegram ще не прив'язаний до профілю барбера. Передайте цей Chat ID адміністратору: ${chatId}`,
      )
      return
    }

    ctx.barber = barber
    await next()
  })

  bot.command('start', async (ctx) => {
    pendingCustomBlock.delete(ctx.barber.id)
    await ctx.reply(
      `Вітаємо, ${ctx.barber.name}! Ви будете отримувати сповіщення про нові записи та можете керувати своїм графіком тут.`,
      { reply_markup: mainKeyboard },
    )
  })

  bot.command('today', (ctx) => sendSchedule(ctx, payload, 0))
  bot.hears('Сьогодні', (ctx) => sendSchedule(ctx, payload, 0))

  bot.command('tomorrow', (ctx) => sendSchedule(ctx, payload, 1))
  bot.hears('Завтра', (ctx) => sendSchedule(ctx, payload, 1))

  bot.command('block', (ctx) => startBlockFlow(ctx))
  bot.hears('Заблокувати час', (ctx) => startBlockFlow(ctx))

  bot.command('unblock', (ctx) => sendUnblockList(ctx, payload))
  bot.hears('Розблокувати', (ctx) => sendUnblockList(ctx, payload))

  // Appointment confirm / complete / cancel inline buttons
  bot.callbackQuery(/^appt:(confirm|complete|cancel):(\d+)$/, async (ctx) => {
    const action = ctx.match[1] as 'confirm' | 'complete' | 'cancel'
    const appointmentId = Number(ctx.match[2])

    const appointment = await payload
      .findByID({
        collection: 'appointments',
        id: appointmentId,
        depth: 1,
        overrideAccess: true,
      })
      .catch(() => null)

    if (!appointment || extractRelationshipId(appointment.barber) !== ctx.barber.id) {
      await ctx.answerCallbackQuery({
        text: 'Запис не знайдено або він належить іншому майстру.',
        show_alert: true,
      })
      return
    }

    const nextStatus =
      action === 'confirm' ? 'confirmed' : action === 'complete' ? 'completed' : 'cancelled'

    try {
      await payload.update({
        collection: 'appointments',
        id: appointmentId,
        data: { status: nextStatus },
        context: { skipTelegramSync: true },
        overrideAccess: true,
      })
    } catch (err) {
      console.warn('[bot] Failed to update appointment status:', err)
      await ctx.answerCallbackQuery({
        text: 'Не вдалося оновити статус.',
        show_alert: true,
      })
      return
    }

    const serviceTitles: string[] = []
    if (Array.isArray(appointment.services) && appointment.services.length > 0) {
      for (const s of appointment.services) {
        if (s && typeof s === 'object' && 'title' in s) {
          serviceTitles.push((s as Service).title)
        }
      }
    }
    if (serviceTitles.length === 0 && appointment.service && typeof appointment.service === 'object') {
      serviceTitles.push((appointment.service as Service).title)
    }
    if (serviceTitles.length === 0) {
      const ids = extractAppointmentServiceIds(appointment)
      if (ids.length > 0) {
        const res = await payload.find({
          collection: 'services',
          where: { id: { in: ids } },
          limit: ids.length,
          depth: 0,
          overrideAccess: true,
        })
        for (const s of res.docs) serviceTitles.push(s.title)
      }
    }

    const messageText = formatBarberAppointmentMessage({
      serviceTitles,
      servicePrice: typeof appointment.price === 'number' ? appointment.price : 0,
      startTimeIso: appointment.startTime,
      endTimeIso: appointment.endTime,
      clientName: appointment.clientName,
      clientPhone: appointment.clientPhone,
      clientTelegram: appointment.clientTelegram,
      status: nextStatus,
    })
    const replyMarkup = buildBarberAppointmentKeyboard(appointmentId, nextStatus)

    await ctx.editMessageText(messageText, {
      parse_mode: 'HTML',
      reply_markup: replyMarkup,
    })
    await ctx.answerCallbackQuery({
      text:
        action === 'confirm'
          ? 'Запис підтверджено'
          : action === 'complete'
            ? 'Візит завершено'
            : 'Запис скасовано',
    })
  })

  // Block flow: choose day -> preset or custom
  bot.callbackQuery(/^block:date:(today|tomorrow)$/, async (ctx) => {
    const target = ctx.match[1] as 'today' | 'tomorrow'
    const dateStr = getKyivDateWithOffset(target === 'today' ? 0 : 1)

    const keyboard = new InlineKeyboard()
      .text('13:00–14:00 (Обід)', `block:preset:${dateStr}:lunch`)
      .row()
      .text('Весь день', `block:preset:${dateStr}:fullday`)
      .row()
      .text('Ввести час (ГГ:ХХ-ГГ:ХХ)', `block:custom:${dateStr}`)

    await ctx.editMessageText(
      `Оберіть інтервал блокування на ${formatKyivShortDate(dateStr)}:`,
      { reply_markup: keyboard },
    )
    await ctx.answerCallbackQuery()
  })

  bot.callbackQuery(/^block:preset:(\d{4}-\d{2}-\d{2}):(lunch|fullday)$/, async (ctx) => {
    const dateStr = ctx.match[1]
    const preset = ctx.match[2] as 'lunch' | 'fullday'
    const startStr = preset === 'lunch' ? '13:00' : '00:00'
    const endStr = preset === 'lunch' ? '14:00' : '23:59'
    const reason = preset === 'lunch' ? 'Обід' : 'Вихідний'

    await payload.create({
      collection: 'blocked-slots',
      overrideAccess: true,
      data: {
        barber: ctx.barber.id,
        startTime: kyivDateTimeToUtc(dateStr, startStr).toISOString(),
        endTime: kyivDateTimeToUtc(dateStr, endStr).toISOString(),
        reason,
      },
    })

    await ctx.editMessageText(
      `🚫 Час заблоковано: ${formatKyivShortDate(dateStr)} ${startStr}–${endStr} (${reason}).`,
      { reply_markup: { inline_keyboard: [] } },
    )
    await ctx.answerCallbackQuery({ text: 'Час заблоковано' })
  })

  bot.callbackQuery(/^block:custom:(\d{4}-\d{2}-\d{2})$/, async (ctx) => {
    const dateStr = ctx.match[1]
    pendingCustomBlock.set(ctx.barber.id, dateStr)
    await ctx.editMessageText(
      `Введіть інтервал для ${formatKyivShortDate(dateStr)} у форматі ГГ:ХХ-ГГ:ХХ (наприклад, 15:00-17:30):`,
      { reply_markup: { inline_keyboard: [] } },
    )
    await ctx.answerCallbackQuery()
  })

  // Unblock inline action
  bot.callbackQuery(/^unblock:(\d+)$/, async (ctx) => {
    const slotId = Number(ctx.match[1])
    const slot = await payload
      .findByID({
        collection: 'blocked-slots',
        id: slotId,
        depth: 0,
        overrideAccess: true,
      })
      .catch(() => null)

    if (!slot || extractRelationshipId(slot.barber) !== ctx.barber.id) {
      await ctx.answerCallbackQuery({
        text: 'Блокування не знайдено.',
        show_alert: true,
      })
      return
    }

    await payload.delete({
      collection: 'blocked-slots',
      id: slotId,
      overrideAccess: true,
    })

    await ctx.editMessageText('✅ Блокування видалено.', {
      reply_markup: { inline_keyboard: [] },
    })
    await ctx.answerCallbackQuery({ text: 'Видалено' })
  })

  // Custom block time input
  bot.on('message:text', async (ctx) => {
    const dateStr = pendingCustomBlock.get(ctx.barber.id)
    if (!dateStr) return

    const parsed = parseBlockTimeRange(ctx.message.text)
    if (!parsed) {
      await ctx.reply(
        'Невірний формат. Введіть час у форматі ГГ:ХХ-ГГ:ХХ, наприклад: 15:00-17:30',
      )
      return
    }

    pendingCustomBlock.delete(ctx.barber.id)

    await payload.create({
      collection: 'blocked-slots',
      overrideAccess: true,
      data: {
        barber: ctx.barber.id,
        startTime: kyivDateTimeToUtc(dateStr, parsed.startTime).toISOString(),
        endTime: kyivDateTimeToUtc(dateStr, parsed.endTime).toISOString(),
        reason: 'Заблоковано майстром',
      },
    })

    await ctx.reply(
      `🚫 Час заблоковано: ${formatKyivShortDate(dateStr)} ${parsed.startTime}–${parsed.endTime}.`,
      { reply_markup: mainKeyboard },
    )
  })

  bot.catch((err) => {
    console.error('[bot] Error handling update:', err.error)
  })

  return bot
}
