import { describe, expect, it } from 'vitest'

import { kyivDateTimeToUtc } from '../availability'
import { formatNewAppointmentMessage, parseBlockTimeRange } from '../telegram'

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
