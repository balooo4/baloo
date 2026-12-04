import { extractRelationshipId } from './booking'

export type PricedGrade = {
  id: number
  name: string
  slug?: string | null
  sortOrder?: number | null
}

export type PricedBarber = {
  id: number
  grade?: number | PricedGrade | null
  isActive?: boolean | null
}

export type PricedService = {
  durationMinutes?: number
  price: number
  barberIds?: number[]
  barbers?: Array<number | { id: number } | null> | null
  gradeOverrides?: Array<{
    grade?: number | { id: number } | null
    price?: number | null
    durationMinutes?: number | null
  }> | null
  barberOverrides?: Array<{
    barber?: number | { id: number } | null
    price?: number | null
    durationMinutes?: number | null
  }> | null
}

export function resolveBarberGradeInfo(
  grade: PricedBarber['grade'],
): PricedGrade | null {
  if (!grade || typeof grade !== 'object') return null
  if (typeof grade.id !== 'number' || typeof grade.name !== 'string') return null
  return {
    id: grade.id,
    name: grade.name,
    slug: grade.slug ?? null,
    sortOrder: grade.sortOrder ?? 10,
  }
}

/**
 * Resolves the effective UAH price for a `(service, barber)` pair:
 * 1. Explicit `barberOverrides` match for `barber.id`
 * 2. `gradeOverrides` match for `barber.grade` ID
 * 3. Base `service.price`
 */
export function resolveServicePrice(
  service: PricedService,
  barber?: PricedBarber | null,
): number {
  if (!barber) return service.price

  const barberOverride = service.barberOverrides?.find(
    (row) => extractRelationshipId(row.barber) === barber.id,
  )
  if (
    barberOverride &&
    typeof barberOverride.price === 'number' &&
    Number.isFinite(barberOverride.price)
  ) {
    return barberOverride.price
  }

  const gradeId = extractRelationshipId(barber.grade)
  if (gradeId !== null) {
    const gradeOverride = service.gradeOverrides?.find(
      (row) => extractRelationshipId(row.grade) === gradeId,
    )
    if (
      gradeOverride &&
      typeof gradeOverride.price === 'number' &&
      Number.isFinite(gradeOverride.price)
    ) {
      return gradeOverride.price
    }
  }

  return service.price
}

/**
 * Resolves the effective duration (in minutes) for a `(service, barber)` pair:
 * 1. Explicit `barberOverrides` match with `durationMinutes`
 * 2. `gradeOverrides` match for `barber.grade` ID with `durationMinutes`
 * 3. Base `service.durationMinutes`
 */
export function resolveServiceDuration(
  service: PricedService,
  barber?: PricedBarber | null,
): number {
  const base = service.durationMinutes ?? 0
  if (!barber) return base

  const barberOverride = service.barberOverrides?.find(
    (row) => extractRelationshipId(row.barber) === barber.id,
  )
  if (
    barberOverride &&
    typeof barberOverride.durationMinutes === 'number' &&
    Number.isFinite(barberOverride.durationMinutes) &&
    barberOverride.durationMinutes > 0
  ) {
    return barberOverride.durationMinutes
  }

  const gradeId = extractRelationshipId(barber.grade)
  if (gradeId !== null) {
    const gradeOverride = service.gradeOverrides?.find(
      (row) => extractRelationshipId(row.grade) === gradeId,
    )
    if (
      gradeOverride &&
      typeof gradeOverride.durationMinutes === 'number' &&
      Number.isFinite(gradeOverride.durationMinutes) &&
      gradeOverride.durationMinutes > 0
    ) {
      return gradeOverride.durationMinutes
    }
  }

  return base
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

export function resolveServicesTotals(
  services: PricedService[],
  barber?: PricedBarber | null,
): { totalDuration: number; totalPrice: number } {
  let totalDuration = 0
  let totalPrice = 0

  for (const svc of services) {
    totalDuration += resolveServiceDuration(svc, barber)
    totalPrice += resolveServicePrice(svc, barber)
  }

  return { totalDuration, totalPrice }
}

export function formatServicesDurationRange(
  services: PricedService[],
  eligibleBarbers: PricedBarber[],
): string {
  if (eligibleBarbers.length === 0) {
    const baseTotal = services.reduce((sum, s) => sum + (s.durationMinutes ?? 0), 0)
    return `${baseTotal} хв`
  }

  const durations = eligibleBarbers.map((b) => resolveServicesTotals(services, b).totalDuration)
  const minDur = Math.min(...durations)
  const maxDur = Math.max(...durations)
  return minDur === maxDur ? `${minDur} хв` : `${minDur}–${maxDur} хв`
}

export function formatServicesPriceRange(
  services: PricedService[],
  eligibleBarbers: PricedBarber[],
): string {
  if (eligibleBarbers.length === 0) {
    const baseTotal = services.reduce((sum, s) => sum + s.price, 0)
    return `${new Intl.NumberFormat('uk-UA').format(baseTotal)} ₴`
  }

  const totals = eligibleBarbers.map((b) => resolveServicesTotals(services, b).totalPrice)
  const minPrice = Math.min(...totals)
  const maxPrice = Math.max(...totals)
  const fmt = (v: number) => new Intl.NumberFormat('uk-UA').format(v)

  return minPrice === maxPrice ? `${fmt(minPrice)} ₴` : `${fmt(minPrice)}–${fmt(maxPrice)} ₴`
}

/**
 * Reads `services` (multi-service array) with fallback to legacy single `service`.
 */
export function extractAppointmentServiceIds(appt: {
  services?: unknown
  service?: unknown
}): number[] {
  if (Array.isArray(appt.services) && appt.services.length > 0) {
    const ids = appt.services
      .map((s) => extractRelationshipId(s))
      .filter((id): id is number => id !== null)
    if (ids.length > 0) return ids
  }
  const single = extractRelationshipId(appt.service)
  return single !== null ? [single] : []
}
