import { describe, expect, it } from 'vitest'

import { isValidPhone, normalizePhone } from '../phone'

describe('normalizePhone', () => {
  it('normalizes 10-digit 0XXXXXXXXX numbers to +380XXXXXXXXX', () => {
    expect(normalizePhone('0671234567')).toBe('+380671234567')
    expect(normalizePhone(' (067) 123-45-67 ')).toBe('+380671234567')
  })

  it('normalizes 11-digit 80XXXXXXXXX numbers to +380XXXXXXXXX', () => {
    expect(normalizePhone('80671234567')).toBe('+380671234567')
  })

  it('normalizes 12-digit 380XXXXXXXXX and +380XXXXXXXXX numbers to +380XXXXXXXXX', () => {
    expect(normalizePhone('380671234567')).toBe('+380671234567')
    expect(normalizePhone('+380 67 123 45 67')).toBe('+380671234567')
  })

  it('preserves international numbers with leading +', () => {
    expect(normalizePhone('+48 123 456 789')).toBe('+48123456789')
  })
})

describe('isValidPhone', () => {
  it('accepts valid Ukrainian and international numbers', () => {
    expect(isValidPhone('0671234567')).toBe(true)
    expect(isValidPhone('+380 (67) 123-45-67')).toBe(true)
    expect(isValidPhone('+48 123 456 789')).toBe(true)
  })

  it('rejects too-short or invalid strings', () => {
    expect(isValidPhone('12345')).toBe(false)
    expect(isValidPhone('abc-def-ghij')).toBe(false)
    expect(isValidPhone('')).toBe(false)
  })
})
