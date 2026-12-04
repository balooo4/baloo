'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'

import {
  formatServicesDurationRange,
  formatServicesPriceRange,
  resolveServicePrice,
  resolveServicesTotals,
  type PricedGrade,
  type PricedService,
} from '@/lib/pricing'

export type BookingServiceOption = {
  id: number
  title: string
  durationMinutes: number
  price: number
  gradeOverrides: Array<{
    gradeId: number | null
    price: number | null
    durationMinutes?: number | null
  }>
  barberOverrides: Array<{
    barberId: number | null
    price: number | null
    durationMinutes?: number | null
  }>
  barberIds: number[]
}

export type BookingBarberOption = {
  id: number
  name: string
  grade: PricedGrade | null
  bio: string | null
  photoUrl: string | null
}

type AvailabilitySlot = {
  startTime: string
  endTime: string
  localStartTime: string
  localEndTime: string
  availableBarberIds: number[]
}

type ConfirmationState = {
  id: number
  status: string
  startTime: string
  endTime: string
  serviceTitle: string
  serviceDuration: number
  servicePrice: number
  barberName: string
  dateLabel: string
  localTime: string
}

type BookingFlowProps = {
  services: BookingServiceOption[]
  barbers: BookingBarberOption[]
  initialBarberId: number | null
  dateOptions: Array<{
    date: string
    weekdayShort: string
    dayLabel: string
    isToday: boolean
  }>
  botUsername: string | null
}

function formatPrice(price: number): string {
  return `${new Intl.NumberFormat('uk-UA').format(price)} грн`
}

function toPricedService(s: BookingServiceOption): PricedService {
  return {
    durationMinutes: s.durationMinutes,
    price: s.price,
    barberIds: s.barberIds,
    gradeOverrides: s.gradeOverrides.map((o) => ({
      grade: o.gradeId,
      price: o.price,
      durationMinutes: o.durationMinutes ?? null,
    })),
    barberOverrides: s.barberOverrides.map((o) => ({
      barber: o.barberId,
      price: o.price,
      durationMinutes: o.durationMinutes ?? null,
    })),
  }
}

export function BookingFlow({
  services,
  barbers,
  initialBarberId,
  dateOptions,
  botUsername,
}: BookingFlowProps) {
  const validInitialBarber =
    initialBarberId !== null && barbers.some((b) => b.id === initialBarberId)
      ? initialBarberId
      : null

  const [selectedBarberId, setSelectedBarberId] = useState<number | 'any'>(
    validInitialBarber ?? 'any',
  )
  const [barberStepCollapsed, setBarberStepCollapsed] = useState<boolean>(
    validInitialBarber !== null,
  )
  const [gradeFilter, setGradeFilter] = useState<'all' | number>('all')

  const [selectedServiceIds, setSelectedServiceIds] = useState<number[]>(() => {
    if (validInitialBarber !== null) {
      const match = services.find((s) => s.barberIds.includes(validInitialBarber))
      if (match) return [match.id]
    }
    return services[0] ? [services[0].id] : []
  })

  const [selectedDate, setSelectedDate] = useState<string>(dateOptions[0]?.date ?? '')
  const [availabilityState, setAvailabilityState] = useState<{
    key: string | null
    slots: AvailabilitySlot[]
    error: string | null
  }>({ key: null, slots: [], error: null })
  const [refreshTick, setRefreshTick] = useState(0)
  const [selectedSlot, setSelectedSlot] = useState<AvailabilitySlot | null>(null)

  const [clientName, setClientName] = useState('')
  const [clientPhone, setClientPhone] = useState('')
  const [clientTelegram, setClientTelegram] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [confirmation, setConfirmation] = useState<ConfirmationState | null>(null)

  const selectedServices = useMemo(
    () => services.filter((s) => selectedServiceIds.includes(s.id)),
    [services, selectedServiceIds],
  )

  const eligibleBarbers = useMemo(() => {
    if (selectedServices.length === 0) return barbers
    return barbers.filter((b) =>
      selectedServices.every((s) => s.barberIds.includes(b.id)),
    )
  }, [barbers, selectedServices])

  const distinctGrades = useMemo(() => {
    const map = new Map<number, PricedGrade>()
    for (const b of eligibleBarbers) {
      if (b.grade && !map.has(b.grade.id)) {
        map.set(b.grade.id, b.grade)
      }
    }
    return Array.from(map.values()).sort((a, b) => (a.sortOrder ?? 10) - (b.sortOrder ?? 10))
  }, [eligibleBarbers])

  const filteredBarbers = useMemo(() => {
    if (gradeFilter === 'all') return eligibleBarbers
    return eligibleBarbers.filter((b) => b.grade?.id === gradeFilter)
  }, [eligibleBarbers, gradeFilter])

  const selectedBarberObj = useMemo(
    () =>
      selectedBarberId === 'any'
        ? null
        : barbers.find((b) => b.id === selectedBarberId) ?? null,
    [barbers, selectedBarberId],
  )

  const totals = useMemo(() => {
    const priced = selectedServices.map(toPricedService)
    if (selectedBarberObj) {
      const { totalDuration, totalPrice } = resolveServicesTotals(priced, selectedBarberObj)
      return {
        totalDuration,
        durationLabel: `${totalDuration} хв`,
        priceLabel: formatPrice(totalPrice),
      }
    }
    const totalDuration = priced.reduce((sum, s) => sum + (s.durationMinutes ?? 0), 0)
    return {
      totalDuration,
      durationLabel: formatServicesDurationRange(priced, eligibleBarbers),
      priceLabel: formatServicesPriceRange(priced, eligibleBarbers),
    }
  }, [selectedServices, selectedBarberObj, eligibleBarbers])

  const handleToggleService = (serviceId: number) => {
    setSelectedSlot(null)
    setSelectedServiceIds((prev) => {
      const next = prev.includes(serviceId)
        ? prev.length > 1
          ? prev.filter((id) => id !== serviceId)
          : prev
        : [...prev, serviceId]

      if (selectedBarberId !== 'any') {
        const nextSvcs = services.filter((s) => next.includes(s.id))
        const stillEligible = nextSvcs.every((s) => s.barberIds.includes(selectedBarberId))
        if (!stillEligible) {
          setSelectedBarberId('any')
          setBarberStepCollapsed(false)
        }
      }
      return next
    })
  }

  const serviceIdsParam = selectedServiceIds.join(',')
  const requestKey =
    selectedServiceIds.length > 0 && selectedDate && !confirmation
      ? `${serviceIdsParam}:${selectedDate}:${selectedBarberId}:${refreshTick}`
      : null

  useEffect(() => {
    if (!requestKey || selectedServiceIds.length === 0 || !selectedDate) return
    const controller = new AbortController()

    const params = new URLSearchParams({
      serviceIds: serviceIdsParam,
      date: selectedDate,
      barberId: String(selectedBarberId),
    })

    fetch(`/api/availability?${params.toString()}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (res) => {
        const data = (await res.json()) as { slots?: AvailabilitySlot[]; error?: string }
        if (controller.signal.aborted) return
        if (!res.ok) {
          setAvailabilityState({
            key: requestKey,
            slots: [],
            error: data.error || 'Не вдалося завантажити доступний час.',
          })
          return
        }
        setAvailabilityState({ key: requestKey, slots: data.slots ?? [], error: null })
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return
        if (controller.signal.aborted) return
        setAvailabilityState({
          key: requestKey,
          slots: [],
          error: 'Помилка зʼєднання. Спробуйте ще раз.',
        })
      })

    return () => controller.abort()
  }, [requestKey, serviceIdsParam, selectedServiceIds.length, selectedDate, selectedBarberId])

  const slotsLoading = Boolean(requestKey && availabilityState.key !== requestKey)
  const slots = useMemo(
    () => (availabilityState.key === requestKey ? availabilityState.slots : []),
    [availabilityState.key, availabilityState.slots, requestKey],
  )
  const slotsError = availabilityState.key === requestKey ? availabilityState.error : null

  const groupedSlots = useMemo(() => {
    const morning: AvailabilitySlot[] = []
    const afternoon: AvailabilitySlot[] = []
    const evening: AvailabilitySlot[] = []

    for (const slot of slots) {
      const hour = Number(slot.localStartTime.split(':')[0])
      if (hour < 12) morning.push(slot)
      else if (hour < 17) afternoon.push(slot)
      else evening.push(slot)
    }

    return [
      { key: 'morning', label: 'Ранок', items: morning },
      { key: 'afternoon', label: 'День', items: afternoon },
      { key: 'evening', label: 'Вечір', items: evening },
    ].filter((g) => g.items.length > 0)
  }, [slots])

  const refreshAvailability = useCallback(() => {
    setSelectedSlot(null)
    setRefreshTick((t) => t + 1)
  }, [])

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (selectedServices.length === 0 || !selectedSlot) return

    setSubmitting(true)
    setSubmitError(null)

    try {
      const res = await fetch('/api/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceIds: selectedServiceIds,
          barberId: selectedBarberId,
          startTime: selectedSlot.startTime,
          clientName: clientName.trim(),
          clientPhone: clientPhone.trim(),
          clientTelegram: clientTelegram.trim() || undefined,
        }),
      })

      const data = (await res.json()) as {
        error?: string
        appointment?: {
          id: number
          status: string
          price: number
          startTime: string
          endTime: string
          service: { title: string; durationMinutes: number; price: number }
          barber: { name: string }
        }
      }

      if (res.status === 409) {
        setSubmitError(data.error || 'Цей час уже зайнятий. Оберіть інший слот.')
        refreshAvailability()
        return
      }

      if (!res.ok || !data.appointment) {
        setSubmitError(data.error || 'Не вдалося створити запис. Перевірте введені дані.')
        return
      }

      const dateOption = dateOptions.find((d) => d.date === selectedDate)
      setConfirmation({
        id: data.appointment.id,
        status: data.appointment.status,
        startTime: data.appointment.startTime,
        endTime: data.appointment.endTime,
        serviceTitle: data.appointment.service.title,
        serviceDuration: data.appointment.service.durationMinutes,
        servicePrice: data.appointment.price ?? data.appointment.service.price,
        barberName: data.appointment.barber.name,
        dateLabel: dateOption ? `${dateOption.dayLabel} (${dateOption.weekdayShort})` : selectedDate,
        localTime: selectedSlot.localStartTime,
      })
    } catch {
      setSubmitError('Помилка мережі. Спробуйте ще раз.')
    } finally {
      setSubmitting(false)
    }
  }

  const resetBooking = () => {
    setConfirmation(null)
    setSelectedSlot(null)
    setSubmitError(null)
  }

  if (services.length === 0) {
    return (
      <div className="rounded-sm border border-white/10 bg-[#141418] p-8 text-center text-zinc-400">
        Наразі немає активних послуг для онлайн-запису.
      </div>
    )
  }

  if (confirmation) {
    const deepLinkUrl = botUsername
      ? `https://t.me/${botUsername.replace(/^@/, '')}?start=appt_${confirmation.id}`
      : null

    return (
      <div className="rounded-sm border border-[#C8A26A]/50 bg-[#141418] p-6 sm:p-10">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C8A26A]">
          Запис №{confirmation.id}
        </p>
        <h2 className="mt-2 text-2xl font-bold text-[#F5F5F7] sm:text-3xl">
          Дякуємо! Заявку на запис створено
        </h2>
        <p className="mt-2 text-sm text-zinc-400">
          Статус: <span className="font-semibold text-[#C8A26A]">Очікує підтвердження</span>.
          Майстер або адміністратор підтвердить візит найближчим часом.
        </p>

        <dl className="mt-8 grid gap-4 border-y border-white/10 py-6 sm:grid-cols-2">
          <div>
            <dt className="text-xs uppercase tracking-wider text-zinc-500">Послуги</dt>
            <dd className="mt-1 text-base font-semibold text-[#F5F5F7]">
              {confirmation.serviceTitle} ({confirmation.serviceDuration} хв ·{' '}
              {formatPrice(confirmation.servicePrice)})
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wider text-zinc-500">Майстер</dt>
            <dd className="mt-1 text-base font-semibold text-[#F5F5F7]">
              {confirmation.barberName}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wider text-zinc-500">Дата</dt>
            <dd className="mt-1 text-base font-semibold text-[#F5F5F7]">
              {confirmation.dateLabel}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wider text-zinc-500">Час</dt>
            <dd className="mt-1 text-base font-semibold text-[#C8A26A]">
              {confirmation.localTime} (Київ)
            </dd>
          </div>
        </dl>

        <div className="mt-8 flex flex-wrap gap-4">
          {deepLinkUrl && (
            <a
              href={deepLinkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-sm bg-[#2AABEE] px-6 py-3 text-xs font-semibold uppercase tracking-wider text-white transition-opacity hover:opacity-90"
            >
              ✈️ Отримати нагадування в Telegram
            </a>
          )}
          <button
            type="button"
            onClick={resetBooking}
            className="rounded-sm bg-[#C8A26A] px-6 py-3 text-xs font-semibold uppercase tracking-wider text-[#0B0B0D] transition-colors hover:bg-[#D8B580]"
          >
            Створити ще один запис
          </button>
          <Link
            href="/"
            className="rounded-sm border border-white/15 px-6 py-3 text-xs font-semibold uppercase tracking-wider text-[#F5F5F7] transition-colors hover:border-[#C8A26A]"
          >
            На головну
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      {/* Pre-selected Barber Banner (when opened via /booking?barberId=...) */}
      {barberStepCollapsed && selectedBarberObj && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-sm border border-[#C8A26A]/50 bg-[#141418] px-6 py-4">
          <div>
            <p className="text-xs uppercase tracking-wider text-zinc-400">Обраний майстер</p>
            <p className="mt-0.5 text-base font-bold text-[#F5F5F7]">
              {selectedBarberObj.name}{' '}
              {selectedBarberObj.grade && (
                <span className="text-xs font-medium text-[#C8A26A]">
                  ({selectedBarberObj.grade.name})
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setBarberStepCollapsed(false)}
            className="text-xs font-semibold uppercase tracking-wider text-[#C8A26A] hover:text-[#D8B580]"
          >
            Змінити майстра
          </button>
        </div>
      )}

      {/* Step 1: Multi-Service Selection */}
      <section className="rounded-sm border border-white/10 bg-[#141418] p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C8A26A]">
            Крок 1 · Оберіть послуги (можна декілька)
          </h2>
          <span className="text-xs font-semibold text-[#F5F5F7]">
            Разом: {totals.durationLabel} ·{' '}
            <span className="text-[#C8A26A]">{totals.priceLabel}</span>
          </span>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {services.map((service) => {
            const active = selectedServiceIds.includes(service.id)
            const priced = toPricedService(service)
            const priceText = selectedBarberObj
              ? formatPrice(resolveServicePrice(priced, selectedBarberObj))
              : formatServicesPriceRange([priced], eligibleBarbers)

            return (
              <button
                key={service.id}
                type="button"
                onClick={() => handleToggleService(service.id)}
                className={`flex items-center justify-between gap-4 rounded-sm border p-4 text-left transition-colors ${
                  active
                    ? 'border-[#C8A26A] bg-[#1B1B21]'
                    : 'border-white/10 bg-[#0B0B0D] hover:border-white/25'
                }`}
              >
                <div className="flex items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-xs border text-[11px] font-bold ${
                      active
                        ? 'border-[#C8A26A] bg-[#C8A26A] text-[#0B0B0D]'
                        : 'border-white/25 text-transparent'
                    }`}
                  >
                    ✓
                  </span>
                  <div>
                    <p className="font-semibold text-[#F5F5F7]">{service.title}</p>
                    <p className="mt-1 text-xs text-zinc-400">{service.durationMinutes} хв</p>
                  </div>
                </div>
                <span className="shrink-0 font-bold text-[#C8A26A]">{priceText}</span>
              </button>
            )
          })}
        </div>
      </section>

      {/* Step 2: Barber (hidden when collapsed from ?barberId=...) */}
      {!barberStepCollapsed && (
        <section className="rounded-sm border border-white/10 bg-[#141418] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C8A26A]">
              Крок 2 · Оберіть майстра
            </h2>
            <p className="text-xs text-zinc-400">
              Вартість послуг залежить від категорії майстра.
            </p>
          </div>

          {distinctGrades.length > 1 && (
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setGradeFilter('all')}
                className={`rounded-sm border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  gradeFilter === 'all'
                    ? 'border-[#C8A26A] bg-[#C8A26A] text-[#0B0B0D]'
                    : 'border-white/15 bg-[#0B0B0D] text-zinc-300 hover:border-white/30'
                }`}
              >
                Усі майстри
              </button>
              {distinctGrades.map((grade) => (
                <button
                  key={grade.id}
                  type="button"
                  onClick={() => setGradeFilter(grade.id)}
                  className={`rounded-sm border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    gradeFilter === grade.id
                      ? 'border-[#C8A26A] bg-[#C8A26A] text-[#0B0B0D]'
                      : 'border-white/15 bg-[#0B0B0D] text-zinc-300 hover:border-white/30'
                  }`}
                >
                  {grade.name}
                </button>
              ))}
            </div>
          )}

          {eligibleBarbers.length === 0 ? (
            <p className="mt-4 text-sm text-zinc-400">
              Для обраної комбінації послуг поки немає доступних майстрів.
            </p>
          ) : (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedBarberId('any')
                  setSelectedSlot(null)
                }}
                className={`rounded-sm border p-4 text-left transition-colors ${
                  selectedBarberId === 'any'
                    ? 'border-[#C8A26A] bg-[#1B1B21]'
                    : 'border-white/10 bg-[#0B0B0D] hover:border-white/25'
                }`}
              >
                <p className="font-semibold text-[#F5F5F7]">Будь-який вільний майстер</p>
                <p className="mt-1 text-xs text-zinc-400">Найбільше вільних годин</p>
              </button>

              {filteredBarbers.map((barber) => {
                const active = selectedBarberId === barber.id
                const barberTotal = resolveServicesTotals(
                  selectedServices.map(toPricedService),
                  barber,
                ).totalPrice

                return (
                  <button
                    key={barber.id}
                    type="button"
                    onClick={() => {
                      setSelectedBarberId(barber.id)
                      setSelectedSlot(null)
                    }}
                    className={`rounded-sm border p-4 text-left transition-colors ${
                      active
                        ? 'border-[#C8A26A] bg-[#1B1B21]'
                        : 'border-white/10 bg-[#0B0B0D] hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-[#F5F5F7]">{barber.name}</p>
                      <span className="text-xs font-bold text-[#C8A26A]">
                        {formatPrice(barberTotal)}
                      </span>
                    </div>
                    {barber.grade && (
                      <p className="mt-1 text-[11px] uppercase tracking-wider text-zinc-400">
                        {barber.grade.name}
                      </p>
                    )}
                    {barber.bio && (
                      <p className="mt-1 line-clamp-1 text-xs text-zinc-500">{barber.bio}</p>
                    )}
                  </button>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* Step 3: Date & Grouped Time Slots */}
      <section className="rounded-sm border border-white/10 bg-[#141418] p-6">
        <h2 className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C8A26A]">
          Крок 3 · Оберіть дату та час
        </h2>

        <div className="mt-4 flex gap-2 overflow-x-auto pb-2">
          {dateOptions.map((opt) => {
            const active = opt.date === selectedDate
            return (
              <button
                key={opt.date}
                type="button"
                onClick={() => {
                  setSelectedDate(opt.date)
                  setSelectedSlot(null)
                }}
                className={`flex shrink-0 flex-col items-center rounded-sm border px-3.5 py-2.5 text-center transition-colors ${
                  active
                    ? 'border-[#C8A26A] bg-[#C8A26A] text-[#0B0B0D]'
                    : 'border-white/10 bg-[#0B0B0D] text-[#F5F5F7] hover:border-white/25'
                }`}
              >
                <span className="text-[11px] font-semibold uppercase">
                  {opt.isToday ? 'Сьогодні' : opt.weekdayShort}
                </span>
                <span className="mt-0.5 text-sm font-bold">{opt.dayLabel}</span>
              </button>
            )
          })}
        </div>

        <div className="mt-6">
          {slotsLoading ? (
            <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-10 animate-pulse rounded-sm border border-white/10 bg-[#0B0B0D]"
                />
              ))}
            </div>
          ) : slotsError ? (
            <p className="text-sm text-red-400">{slotsError}</p>
          ) : groupedSlots.length === 0 ? (
            <div className="rounded-sm border border-white/10 bg-[#0B0B0D] p-4">
              <p className="text-sm text-zinc-400">
                На обрану дату вільних годин немає. Спробуйте інший день або іншого майстра.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {(() => {
                  const idx = dateOptions.findIndex((d) => d.date === selectedDate)
                  const nextOpt = idx >= 0 ? dateOptions[idx + 1] : undefined
                  if (!nextOpt) return null
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDate(nextOpt.date)
                        setSelectedSlot(null)
                      }}
                      className="min-h-[38px] rounded-sm border border-[#C8A26A]/50 px-3.5 py-1.5 text-xs font-semibold text-[#E6C994] transition-colors hover:bg-[#C8A26A] hover:text-[#0B0B0D]"
                    >
                      Наступний день →
                    </button>
                  )
                })()}
                {selectedBarberId !== 'any' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedBarberId('any')
                      setSelectedSlot(null)
                    }}
                    className="min-h-[38px] rounded-sm border border-white/15 px-3.5 py-1.5 text-xs font-semibold text-zinc-200 transition-colors hover:border-[#C8A26A] hover:text-[#C8A26A]"
                  >
                    Показати будь-якого майстра
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {groupedSlots.map((group) => (
                <div key={group.key}>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    {group.label}
                  </p>
                  <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
                    {group.items.map((slot) => {
                      const active = selectedSlot?.startTime === slot.startTime
                      return (
                        <button
                          key={slot.startTime}
                          type="button"
                          onClick={() => setSelectedSlot(slot)}
                          className={`min-h-[44px] rounded-sm border py-2.5 text-sm font-semibold transition-colors ${
                            active
                              ? 'border-[#C8A26A] bg-[#C8A26A] text-[#0B0B0D]'
                              : 'border-white/15 bg-[#0B0B0D] text-[#F5F5F7] hover:border-[#C8A26A]'
                          }`}
                        >
                          {slot.localStartTime}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Step 4: Client Details */}
      <form onSubmit={handleSubmit} className="rounded-sm border border-white/10 bg-[#141418] p-6">
        <h2 className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C8A26A]">
          Крок 4 · Ваші контакти
        </h2>

        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="clientName" className="block text-xs font-medium text-zinc-300">
              Ім&apos;я *
            </label>
            <input
              id="clientName"
              name="clientName"
              type="text"
              required
              minLength={2}
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="Олександр"
              className="mt-1.5 w-full rounded-sm border border-white/15 bg-[#0B0B0D] px-3.5 py-2.5 text-sm text-[#F5F5F7] placeholder:text-zinc-600 focus:border-[#C8A26A] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="clientPhone" className="block text-xs font-medium text-zinc-300">
              Телефон *
            </label>
            <input
              id="clientPhone"
              name="clientPhone"
              type="tel"
              required
              value={clientPhone}
              onChange={(e) => setClientPhone(e.target.value)}
              placeholder="+380 67 123 45 67"
              className="mt-1.5 w-full rounded-sm border border-white/15 bg-[#0B0B0D] px-3.5 py-2.5 text-sm text-[#F5F5F7] placeholder:text-zinc-600 focus:border-[#C8A26A] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="clientTelegram" className="block text-xs font-medium text-zinc-300">
              Telegram (необов&apos;язково)
            </label>
            <input
              id="clientTelegram"
              name="clientTelegram"
              type="text"
              value={clientTelegram}
              onChange={(e) => setClientTelegram(e.target.value)}
              placeholder="@username"
              className="mt-1.5 w-full rounded-sm border border-white/15 bg-[#0B0B0D] px-3.5 py-2.5 text-sm text-[#F5F5F7] placeholder:text-zinc-600 focus:border-[#C8A26A] focus:outline-none"
            />
          </div>
        </div>

        {submitError && (
          <p
            role="alert"
            className="mt-4 rounded-sm border border-red-500/40 bg-red-950/30 px-4 py-3 text-sm text-red-300"
          >
            {submitError}
          </p>
        )}

        <div className="mt-6 flex flex-col items-start justify-between gap-4 border-t border-white/10 pt-5 sm:flex-row sm:items-center">
          <div className="text-sm text-zinc-400">
            {selectedServices.length > 0 && selectedSlot ? (
              <span>
                Обрано:{' '}
                <strong className="text-[#F5F5F7]">
                  {selectedServices.map((s) => s.title).join(' + ')}
                </strong>{' '}
                · <strong className="text-[#C8A26A]">{selectedSlot.localStartTime}</strong> (
                {totals.durationLabel} · {totals.priceLabel})
              </span>
            ) : (
              <span>Оберіть дату та вільний час для завершення запису.</span>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting || !selectedSlot || selectedServices.length === 0}
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-sm bg-[#C8A26A] px-7 py-3 text-xs font-semibold uppercase tracking-wider text-[#0B0B0D] transition-colors hover:bg-[#D8B580] disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
          >
            {submitting ? 'Надсилаємо…' : 'Підтвердити запис'}
          </button>
        </div>
      </form>
    </div>
  )
}
