import { describe, expect, it } from 'vitest'

import {
  formatServicePriceRange,
  resolveServicePrice,
  type PricedBarber,
  type PricedService,
} from '../pricing'

describe('resolveServicePrice', () => {
  const service: PricedService = {
    price: 500,
    seniorPrice: 650,
    topPrice: 800,
    barberOverrides: [{ barber: 3, price: 950 }],
  }

  it('uses base price for regular barber or missing barber', () => {
    expect(resolveServicePrice(service, { id: 1, grade: 'barber' })).toBe(500)
    expect(resolveServicePrice(service, null)).toBe(500)
  })

  it('uses seniorPrice / topPrice according to grade', () => {
    expect(resolveServicePrice(service, { id: 2, grade: 'senior' })).toBe(650)
    expect(resolveServicePrice(service, { id: 4, grade: 'top' })).toBe(800)
  })

  it('falls back to base price when tiered price is omitted', () => {
    const flatService: PricedService = { price: 400, seniorPrice: null, topPrice: null }
    expect(resolveServicePrice(flatService, { id: 2, grade: 'senior' })).toBe(400)
    expect(resolveServicePrice(flatService, { id: 4, grade: 'top' })).toBe(400)
  })

  it('prioritizes barberOverrides over grade pricing', () => {
    expect(resolveServicePrice(service, { id: 3, grade: 'barber' })).toBe(950)
  })
})

describe('formatServicePriceRange', () => {
  const barbers: PricedBarber[] = [
    { id: 1, grade: 'barber', isActive: true },
    { id: 2, grade: 'senior', isActive: true },
    { id: 3, grade: 'top', isActive: true },
    { id: 4, grade: 'top', isActive: false },
  ]

  it('returns single price when all assigned active barbers share the same price', () => {
    const uniformService: PricedService = {
      price: 500,
      barberIds: [1, 2],
    }
    expect(formatServicePriceRange(uniformService, barbers)).toBe('500 ₴')
  })

  it('returns min–max range when prices vary across assigned active barbers', () => {
    const tieredService: PricedService = {
      price: 500,
      seniorPrice: 650,
      topPrice: 800,
      barberIds: [1, 2, 3],
    }
    expect(formatServicePriceRange(tieredService, barbers)).toBe('500–800 ₴')
  })

  it('ignores inactive barbers when computing range', () => {
    const service: PricedService = {
      price: 500,
      topPrice: 900,
      barberIds: [1, 4],
    }
    expect(formatServicePriceRange(service, barbers)).toBe('500 ₴')
  })
})
