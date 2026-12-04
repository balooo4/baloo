import { describe, expect, it } from 'vitest'

import { kyivDateTimeToUtc } from '../availability'
import {
  buildAdminOrderKeyboard,
  buildBarberAppointmentKeyboard,
  formatAdminOrderMessage,
  formatBarberAppointmentMessage,
  formatNewAppointmentMessage,
  parseBlockTimeRange,
} from '../telegram'

describe('formatNewAppointmentMessage', () => {
  it('formats appointment details in Europe/Kyiv with HTML escaping', () => {
    const start = kyivDateTimeToUtc('2026-12-01', '14:30').toISOString()
    const end = kyivDateTimeToUtc('2026-12-01', '15:15').toISOString()

    const msg = formatNewAppointmentMessage({
      serviceTitle: 'Стрижка & Борода <VIP>',
      servicePrice: 850,
      startTimeIso: start,
      endTimeIso: end,
      clientName: 'Олександр',
      clientPhone: '+380671234567',
      clientTelegram: '@oleksandr',
    })

    expect(msg).toContain('Новий запис!')
    expect(msg).toContain('Стрижка &amp; Борода &lt;VIP&gt; (850 грн)')
    expect(msg).toContain('14:30–15:15')
    expect(msg).toContain('Олександр')
    expect(msg).toContain('+380671234567')
    expect(msg).toContain('@oleksandr')
  })

  it('omits Telegram line when clientTelegram is empty', () => {
    const start = kyivDateTimeToUtc('2026-12-01', '10:00').toISOString()
    const end = kyivDateTimeToUtc('2026-12-01', '10:30').toISOString()

    const msg = formatNewAppointmentMessage({
      serviceTitle: 'Стрижка',
      servicePrice: 500,
      startTimeIso: start,
      endTimeIso: end,
      clientName: 'Іван',
      clientPhone: '+380671112233',
      clientTelegram: null,
    })

    expect(msg).not.toContain('Telegram:')
  })
})

describe('parseBlockTimeRange', () => {
  it('parses valid HH:mm-HH:mm ranges including en-dash and spaces', () => {
    expect(parseBlockTimeRange('13:00-14:00')).toEqual({ startTime: '13:00', endTime: '14:00' })
    expect(parseBlockTimeRange(' 9:30 – 11:15 ')).toEqual({
      startTime: '09:30',
      endTime: '11:15',
    })
  })

  it('rejects invalid formats, out-of-range times, and end <= start', () => {
    expect(parseBlockTimeRange('13:00')).toBeNull()
    expect(parseBlockTimeRange('25:00-26:00')).toBeNull()
    expect(parseBlockTimeRange('14:00-13:00')).toBeNull()
    expect(parseBlockTimeRange('14:00-14:00')).toBeNull()
    expect(parseBlockTimeRange('abc-def')).toBeNull()
  })
})

describe('formatBarberAppointmentMessage & buildBarberAppointmentKeyboard', () => {
  it('renders status line and preserves HTML tags for confirmed/completed/cancelled/no_show', () => {
    const start = kyivDateTimeToUtc('2026-12-01', '14:30').toISOString()
    const end = kyivDateTimeToUtc('2026-12-01', '15:15').toISOString()

    const confirmed = formatBarberAppointmentMessage({
      serviceTitles: ['Стрижка', 'Борода'],
      servicePrice: 900,
      startTimeIso: start,
      endTimeIso: end,
      clientName: 'Тарас',
      clientPhone: '+380671234567',
      status: 'confirmed',
    })

    expect(confirmed).toContain('💈 <b>Новий запис!</b>')
    expect(confirmed).toContain('<b>Статус:</b> ✅ Підтверджено')
    expect(confirmed).toContain('Стрижка + Борода (900 грн)')

    const completed = formatBarberAppointmentMessage({
      serviceTitles: ['Стрижка'],
      servicePrice: 500,
      startTimeIso: start,
      endTimeIso: end,
      clientName: 'Тарас',
      clientPhone: '+380671234567',
      status: 'completed',
    })
    expect(completed).toContain('<b>Статус:</b> ✅ Завершено')
  })

  it('builds appropriate inline keyboards per status', () => {
    expect(buildBarberAppointmentKeyboard(42, 'pending').inline_keyboard).toHaveLength(2)
    expect(buildBarberAppointmentKeyboard(42, 'confirmed').inline_keyboard).toEqual([
      [
        { text: '✅ Завершено', callback_data: 'appt:complete:42' },
        { text: '❌ Скасувати', callback_data: 'appt:cancel:42' },
      ],
    ])
    expect(buildBarberAppointmentKeyboard(42, 'completed').inline_keyboard).toEqual([])
    expect(buildBarberAppointmentKeyboard(42, 'cancelled').inline_keyboard).toEqual([])
    expect(buildBarberAppointmentKeyboard(42, 'no_show').inline_keyboard).toEqual([])
  })
})

describe('formatAdminOrderMessage & buildAdminOrderKeyboard', () => {
  it('formats order items, delivery, and status cleanly with HTML escaping', () => {
    const msg = formatAdminOrderMessage({
      orderNumber: 'BAL-1007',
      status: 'confirmed',
      deliveryType: 'nova_poshta',
      deliveryAddress: 'м. Київ, відділення №12',
      items: [
        { productTitle: 'Глина <Matte>', quantity: 2, unitPrice: 550, lineTotal: 1100 },
      ],
      totalAmount: 1100,
      customerName: 'Дмитро',
      customerPhone: '+380671234567',
      comment: 'Зателефонуйте після 15:00',
    })

    expect(msg).toContain('🛒 <b>Замовлення BAL-1007</b>')
    expect(msg).toContain('Глина &lt;Matte&gt; × 2 = 1')
    expect(msg).toContain('Нова Пошта — м. Київ, відділення №12')
    expect(msg).toContain('<b>Статус:</b> ✅ Підтверджено')
    expect(msg).toContain('Зателефонуйте після 15:00')
  })

  it('builds appropriate admin order keyboards per status', () => {
    expect(buildAdminOrderKeyboard(7, 'new').inline_keyboard).toHaveLength(2)
    expect(buildAdminOrderKeyboard(7, 'confirmed').inline_keyboard).toEqual([
      [
        { text: '📦 Видано', callback_data: 'order:complete:7' },
        { text: '❌ Скасувати', callback_data: 'order:cancel:7' },
      ],
    ])
    expect(buildAdminOrderKeyboard(7, 'completed').inline_keyboard).toEqual([])
    expect(buildAdminOrderKeyboard(7, 'cancelled').inline_keyboard).toEqual([])
  })
})
