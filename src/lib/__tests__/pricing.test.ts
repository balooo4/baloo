import { describe, expect, it } from 'vitest'

import {
  extractAppointmentServiceIds,
  formatServicePriceRange,
  formatServicesDurationRange,
  formatServicesPriceRange,
  resolveServiceDuration,
  resolveServicePrice,
  resolveServicesTotals,
  type PricedBarber,
  type PricedService,
} from '../pricing'

const GRADE_BARBER = { id: 10, name: 'Барбер', slug: 'barber', sortOrder: 10 }
const GRADE_SENIOR = { id: 20, name: 'Старший барбер', slug: 'senior', sortOrder: 20 }
const GRADE_TOP = { id: 30, name: 'Топ-барбер', slug: 'top', sortOrder: 30 }

describe('resolveServicePrice', () => {
  const service: PricedService = {
    price: 500,
    gradeOverrides: [
      { grade: GRADE_SENIOR.id, price: 650 },
      { grade: GRADE_TOP.id, price: 800 },
    ],
    barberOverrides: [{ barber: 3, price: 950 }],
  }

  it('uses base price for regular barber or missing barber', () => {
    expect(resolveServicePrice(service, { id: 1, grade: GRADE_BARBER })).toBe(500)
    expect(resolveServicePrice(service, null)).toBe(500)
  })

  it('uses gradeOverrides price according to grade', () => {
    expect(resolveServicePrice(service, { id: 2, grade: GRADE_SENIOR })).toBe(650)
    expect(resolveServicePrice(service, { id: 4, grade: GRADE_TOP.id })).toBe(800)
  })

  it('falls back to base price when gradeOverrides is omitted', () => {
    const flatService: PricedService = { price: 400 }
    expect(resolveServicePrice(flatService, { id: 2, grade: GRADE_SENIOR })).toBe(400)
    expect(resolveServicePrice(flatService, { id: 4, grade: GRADE_TOP })).toBe(400)
  })

  it('prioritizes barberOverrides over gradeOverrides', () => {
    expect(resolveServicePrice(service, { id: 3, grade: GRADE_BARBER })).toBe(950)
  })
})

describe('formatServicePriceRange', () => {
  const barbers: PricedBarber[] = [
    { id: 1, grade: GRADE_BARBER, isActive: true },
    { id: 2, grade: GRADE_SENIOR, isActive: true },
    { id: 3, grade: GRADE_TOP, isActive: true },
    { id: 4, grade: GRADE_TOP, isActive: false },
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
      gradeOverrides: [
        { grade: GRADE_SENIOR.id, price: 650 },
        { grade: GRADE_TOP.id, price: 800 },
      ],
      barberIds: [1, 2, 3],
    }
    expect(formatServicePriceRange(tieredService, barbers)).toBe('500–800 ₴')
  })

  it('ignores inactive barbers when computing range', () => {
    const service: PricedService = {
      price: 500,
      gradeOverrides: [{ grade: GRADE_TOP.id, price: 900 }],
      barberIds: [1, 4],
    }
    expect(formatServicePriceRange(service, barbers)).toBe('500 ₴')
  })
})

describe('resolveServicesTotals', () => {
  const haircut: PricedService = {
    price: 500,
    durationMinutes: 45,
    gradeOverrides: [
      { grade: GRADE_SENIOR.id, price: 650 },
      { grade: GRADE_TOP.id, price: 800 },
    ],
  }
  const beard: PricedService = {
    price: 350,
    durationMinutes: 30,
    gradeOverrides: [
      { grade: GRADE_SENIOR.id, price: 450 },
      { grade: GRADE_TOP.id, price: 550 },
    ],
    barberOverrides: [{ barber: 2, price: 400 }],
  }

  it('sums durations and tiered prices for a barber', () => {
    expect(resolveServicesTotals([haircut, beard], { id: 1, grade: GRADE_BARBER })).toEqual({
      totalDuration: 75,
      totalPrice: 850,
    })
    expect(resolveServicesTotals([haircut, beard], { id: 2, grade: GRADE_SENIOR })).toEqual({
      totalDuration: 75,
      totalPrice: 1050, // 650 + override 400
    })
  })
})

describe('formatServicesPriceRange', () => {
  const barbers: PricedBarber[] = [
    { id: 1, grade: GRADE_BARBER, isActive: true },
    { id: 2, grade: GRADE_TOP, isActive: true },
  ]

  it('formats summed min-max range across eligible barbers', () => {
    const services: PricedService[] = [
      { price: 500, gradeOverrides: [{ grade: GRADE_TOP.id, price: 800 }] },
      { price: 300, gradeOverrides: [{ grade: GRADE_TOP.id, price: 450 }] },
    ]
    expect(formatServicesPriceRange(services, barbers)).toBe('800–1 250 ₴')
  })

  it('falls back to base total when no eligible barbers are passed', () => {
    const services: PricedService[] = [{ price: 500 }, { price: 300 }]
    expect(formatServicesPriceRange(services, [])).toBe('800 ₴')
  })
})

describe('extractAppointmentServiceIds', () => {
  it('prefers services array over legacy service field', () => {
    expect(
      extractAppointmentServiceIds({
        services: [1, { id: 3 }],
        service: 9,
      }),
    ).toEqual([1, 3])
  })

  it('falls back to legacy single service when services is empty', () => {
    expect(extractAppointmentServiceIds({ services: [], service: { id: 5 } })).toEqual([5])
    expect(extractAppointmentServiceIds({ service: 5 })).toEqual([5])
    expect(extractAppointmentServiceIds({})).toEqual([])
  })
})

describe('resolveServiceDuration', () => {
  const service: PricedService = {
    price: 500,
    durationMinutes: 60,
    gradeOverrides: [
      { grade: GRADE_SENIOR.id, price: 650, durationMinutes: 45 },
      { grade: GRADE_TOP.id, price: 800, durationMinutes: 30 },
    ],
    barberOverrides: [
      { barber: 3, durationMinutes: 75 }, // duration-only override
      { barber: 5, price: 900, durationMinutes: 45 }, // price + duration override
    ],
  }

  it('uses base duration for regular barber or missing barber', () => {
    expect(resolveServiceDuration(service, { id: 1, grade: GRADE_BARBER })).toBe(60)
    expect(resolveServiceDuration(service, null)).toBe(60)
  })

  it('uses gradeOverrides duration according to grade', () => {
    expect(resolveServiceDuration(service, { id: 2, grade: GRADE_SENIOR })).toBe(45)
    expect(resolveServiceDuration(service, { id: 4, grade: GRADE_TOP })).toBe(30)
  })

  it('prioritizes barberOverrides and keeps grade/base price when override is duration-only', () => {
    expect(resolveServiceDuration(service, { id: 3, grade: GRADE_SENIOR })).toBe(75)
    expect(resolveServicePrice(service, { id: 3, grade: GRADE_SENIOR })).toBe(650)

    expect(resolveServicesTotals([service], { id: 5, grade: GRADE_TOP })).toEqual({
      totalDuration: 45,
      totalPrice: 900,
    })
  })
})

describe('formatServicesDurationRange', () => {
  it('formats min-max duration range when grades differ, or single duration when uniform', () => {
    const barbers: PricedBarber[] = [
      { id: 1, grade: GRADE_BARBER, isActive: true },
      { id: 2, grade: GRADE_TOP, isActive: true },
    ]
    const varying: PricedService[] = [
      {
        price: 500,
        durationMinutes: 60,
        gradeOverrides: [{ grade: GRADE_TOP.id, durationMinutes: 45 }],
      },
    ]
    expect(formatServicesDurationRange(varying, barbers)).toBe('45–60 хв')

    const uniform: PricedService[] = [{ price: 500, durationMinutes: 45 }]
    expect(formatServicesDurationRange(uniform, barbers)).toBe('45 хв')
  })
})
