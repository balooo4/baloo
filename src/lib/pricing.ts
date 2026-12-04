import { extractRelationshipId } from './booking'

export type BarberGrade = 'barber' | 'senior' | 'top'

export const BARBER_GRADE_LABELS: Record<BarberGrade, string> = {
  barber: 'Барбер',
  senior: 'Старший барбер',
  top: 'Топ-барбер',
}

export type PricedBarber = {
  id: number
  grade?: BarberGrade | string | null
  isActive?: boolean | null
}

export type PricedService = {
  price: number
  seniorPrice?: number | null
  topPrice?: number | null
  barberIds?: number[]
  barbers?: Array<number | { id: number } | null> | null
  barberOverrides?: Array<{
    barber?: number | { id: number } | null
    price?: number | null
  }> | null
}

/**
 * Resolves the effective UAH price for a `(service, barber)` pair:
 * 1. Explicit `barberOverrides` match for `barber.id`
 * 2. Tiered `topPrice` / `seniorPrice` matching `barber.grade` (falling back to `service.price`)
 * 3. Base `service.price`
 */
export function resolveServicePrice(
  service: PricedService,
  barber?: PricedBarber | null,
): number {
  if (!barber) return service.price

  const override = service.barberOverrides?.find(
    (row) => extractRelationshipId(row.barber) === barber.id,
  )
  if (override && typeof override.price === 'number' && Number.isFinite(override.price)) {
    return override.price
  }

  if (barber.grade === 'top' && typeof service.topPrice === 'number') {
    return service.topPrice
  }

  if (barber.grade === 'senior' && typeof service.seniorPrice === 'number') {
    return service.seniorPrice
  }

  return service.price
}

/**
 * Formats a service price or price range across its assigned active barbers:
 * e.g. `"500 ₴"` when uniform, or `"500–800 ₴"` when prices vary.
 */
export function formatServicePriceRange(
  service: PricedService,
  activeBarbers: PricedBarber[],
): string {
  const assignedIds =
    service.barberIds ??
    (service.barbers ?? [])
      .map((b) => extractRelationshipId(b))
      .filter((id): id is number => id !== null)

  const eligible = activeBarbers.filter(
    (b) => (b.isActive ?? true) && assignedIds.includes(b.id),
  )

  if (eligible.length === 0) {
    return `${new Intl.NumberFormat('uk-UA').format(service.price)} ₴`
  }

  const prices = eligible.map((b) => resolveServicePrice(service, b))
  const minPrice = Math.min(...prices)
  const maxPrice = Math.max(...prices)
  const fmt = (v: number) => new Intl.NumberFormat('uk-UA').format(v)

  return minPrice === maxPrice ? `${fmt(minPrice)} ₴` : `${fmt(minPrice)}–${fmt(maxPrice)} ₴`
}
