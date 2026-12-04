'use client'

import { useStepNav } from '@payloadcms/ui'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { resolveServicesTotals, type PricedGrade } from '@/lib/pricing'
import { timeToMinutes } from '@/utilities/time'

import styles from './ScheduleJournal.module.css'

const GRID_START_HOUR = 9
const GRID_END_HOUR = 21
const GRID_START_MINUTES = GRID_START_HOUR * 60
const GRID_END_MINUTES = GRID_END_HOUR * 60
const SETTINGS_STORAGE_KEY = 'baloo_schedule_settings_v1'

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('')
}

type ViewMode = 'day' | 'list' | 'week'
type Granularity = 15 | 30
type AppointmentColor = 'default' | 'peach' | 'amber' | 'mint' | 'sky' | 'indigo' | 'rose'
type AppointmentStatus = 'pending' | 'confirmed' | 'completed' | 'no_show' | 'cancelled'

const COLOR_SWATCHES: Array<{ key: AppointmentColor; label: string; hex: string }> = [
  { key: 'default', label: 'Стандартний', hex: '#27272a' },
  { key: 'peach', label: 'Персиковий', hex: '#fb923c' },
  { key: 'amber', label: 'Бурштиновий', hex: '#f59e0b' },
  { key: 'mint', label: 'Мʼятний', hex: '#10b981' },
  { key: 'sky', label: 'Небесний', hex: '#38bdf8' },
  { key: 'indigo', label: 'Індиго', hex: '#818cf8' },
  { key: 'rose', label: 'Рожевий', hex: '#f43f5e' },
]

const STATUS_LABELS: Record<AppointmentStatus, string> = {
  pending: 'Очікує',
  confirmed: 'Підтверджено',
  completed: 'Завершено',
  no_show: "Не з'явився",
  cancelled: 'Скасовано',
}

const STATUS_ICONS: Record<AppointmentStatus, string> = {
  pending: '⏳',
  confirmed: '✓',
  completed: '✓',
  no_show: '⊘',
  cancelled: '✕',
}

type WorkingHour = {
  dayOfWeek?: number | null
  isWorking?: boolean | null
  startTime?: string | null
  endTime?: string | null
}

type EffectiveSchedule = {
  dayType?: 'working' | 'day_off' | 'sick_leave' | 'vacation'
  isWorking: boolean
  startTime: string | null
  endTime: string | null
  isOverride: boolean
  note: string | null
}

function getOffDayLabel(wh?: { dayType?: string } | null): string {
  if (wh?.dayType === 'sick_leave') return 'Лікарняний'
  if (wh?.dayType === 'vacation') return 'Відпустка'
  return 'Вихідний'
}

type ScheduleBarber = {
  id: number
  name: string
  grade?: PricedGrade | null
  gradeId?: number | null
  gradeName?: string
  bufferMinutes?: number
  photoUrl: string | null
  workingHours: WorkingHour[]
  schedulesByDate?: Record<string, EffectiveSchedule>
}

type ScheduleService = {
  id: number
  title: string
  durationMinutes: number
  price: number
  gradeOverrides?: Array<{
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

type CrmClientSearchItem = {
  id: number
  name: string
  phone: string
  notes: string
  visitsCount: number
  noShowCount: number
}

type OpenClientOrder = {
  id: number
  orderNumber: string
  status: string
  totalAmount: number
  items: Array<{ productTitle: string; quantity: number; lineTotal: number }>
}

type ScheduleAppointment = {
  id: number
  barberId: number
  serviceId: number
  serviceIds: number[]
  serviceTitles: string[]
  serviceTitle: string
  servicePrice: number | null
  serviceDuration: number
  startTime: string
  endTime: string
  localDate: string
  localStartTime: string
  localEndTime: string
  clientId: number | null
  clientName: string
  clientPhone: string
  clientTelegram: string | null
  clientNotes: string
  clientVisitsCount: number
  clientNoShowCount: number
  isNewClient: boolean
  notes: string | null
  color: AppointmentColor
  status: AppointmentStatus
  canEdit: boolean
}

type ScheduleBlockedSlot = {
  id: number
  barberId: number
  startTime: string
  endTime: string
  localDate: string
  localStartTime: string
  localEndTime: string
  reason: string | null
  canEdit: boolean
}

type ListRangeMode = 'day' | 'week' | 'month' | 'custom'

function getSpanDays(fromStr: string, toStr: string): number {
  const [fy, fm, fd] = fromStr.split('-').map(Number)
  const [ty, tm, td] = toStr.split('-').map(Number)
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000) + 1
}

function getWeekBounds(dateStr: string): { from: string; to: string } {
  const dow = getDayOfWeekFromDate(dateStr)
  const offset = dow === 0 ? -6 : 1 - dow
  const from = shiftDate(dateStr, offset)
  return { from, to: shiftDate(from, 6) }
}

function getMonthBounds(dateStr: string): { from: string; to: string } {
  const [y, m] = dateStr.split('-').map(Number)
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const prefix = dateStr.slice(0, 7)
  return { from: `${prefix}-01`, to: `${prefix}-${String(days).padStart(2, '0')}` }
}

function formatListDateHeading(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Intl.DateTimeFormat('uk-UA', {
    timeZone: 'Europe/Kyiv',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date(Date.UTC(y, m - 1, d, 12, 0, 0)))
}

type ScheduleData = {
  mode: 'day' | 'week' | 'range'
  date: string
  from?: string
  to?: string
  weekDays: string[]
  selectedBarberId: number | null
  dayOfWeek: number
  actor?: {
    role: 'admin' | 'barber'
    barberProfileId: number | null
  }
  barbers: ScheduleBarber[]
  services: ScheduleService[]
  appointments: ScheduleAppointment[]
  blockedSlots: ScheduleBlockedSlot[]
  summary: {
    totalActive: number
    confirmedCount: number
    pendingCount: number
    expectedRevenue: number
  }
}

function shiftDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0)).toISOString().slice(0, 10)
}

function formatTimeFromMinutes(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60)
  const m = totalMinutes % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

function getKyivNow(): { dateStr: string; minutes: number } {
  const now = new Date()
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Kyiv',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00'
  return {
    dateStr: `${get('year')}-${get('month')}-${get('day')}`,
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
  }
}

function formatWeekPill(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0))
  const wd = new Intl.DateTimeFormat('uk-UA', {
    timeZone: 'Europe/Kyiv',
    weekday: 'short',
  }).format(dt)
  return `${wd.charAt(0).toUpperCase()}${wd.slice(1)} ${d}`
}

function getDayOfWeekFromDate(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

function shiftMonthStr(monthStr: string, delta: number): string {
  const [y, m] = monthStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`
}

function getRingColor(percent: number, isWorkingDay: boolean): string | null {
  if (!isWorkingDay || percent <= 0) return null
  if (percent <= 25) return 'var(--baloo-ring-green, #22c55e)'
  if (percent <= 50) return 'var(--baloo-ring-yellow, #eab308)'
  if (percent <= 80) return 'var(--baloo-ring-orange, #f97316)'
  return 'var(--baloo-ring-red, #ef4444)'
}

const WEEKDAY_HEADERS_UK = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'] as const

export function ScheduleJournal({ initialDate }: { initialDate: string }) {
  const { setStepNav } = useStepNav()
  const router = useRouter()
  const searchParams = useSearchParams()
  const handledClientIdRef = useRef<string | null>(null)

  useEffect(() => {
    setStepNav([{ label: 'Журнал записів' }])
  }, [setStepNav])

  const paramDate = searchParams.get('date')
  const paramView = searchParams.get('view')
  const paramBarberId = searchParams.get('barberId')

  const [date, setDate] = useState(() =>
    paramDate && /^\d{4}-\d{2}-\d{2}$/.test(paramDate) ? paramDate : initialDate,
  )
  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    paramView === 'list' || paramView === 'week' || paramView === 'day' ? paramView : 'day',
  )
  const [weekBarberId, setWeekBarberId] = useState<number | null>(() =>
    paramBarberId && /^\d+$/.test(paramBarberId) ? Number(paramBarberId) : null,
  )
  const [showCancelled, setShowCancelled] = useState(false)
  const [onlyMySchedule, setOnlyMySchedule] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [calendarMonth, setCalendarMonth] = useState(() => initialDate.slice(0, 7))
  const [monthOccupancy, setMonthOccupancy] = useState<
    Record<string, { occupancyPercent: number; isWorkingDay: boolean }>
  >({})
  const [monthLoading, setMonthLoading] = useState(false)
  const settingsRef = useRef<HTMLDivElement | null>(null)
  const calendarRef = useRef<HTMLDivElement | null>(null)
  const gridScrollRef = useRef<HTMLDivElement | null>(null)
  const [settings, setSettings] = useState<{ granularity: Granularity; hiddenBarberIds: number[] }>({
    granularity: 30,
    hiddenBarberIds: [],
  })
  const [refreshTick, setRefreshTick] = useState(0)
  const [listRangeMode, setListRangeMode] = useState<ListRangeMode>('day')
  const [customFrom, setCustomFrom] = useState(initialDate)
  const [customTo, setCustomTo] = useState(shiftDate(initialDate, 6))
  const [rangeHint, setRangeHint] = useState<string | null>(null)
  const [listSearchQuery, setListSearchQuery] = useState('')
  const [listStatusFilter, setListStatusFilter] = useState<'all' | AppointmentStatus>('all')
  const [savingBuffer, setSavingBuffer] = useState(false)

  const [scheduleState, setScheduleState] = useState<{
    key: string | null
    data: ScheduleData | null
    error: string | null
  }>({ key: null, data: null, error: null })

  // Close Settings and Calendar popovers on outside click or Escape
  useEffect(() => {
    if (!settingsOpen && !calendarOpen) return

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (settingsOpen && settingsRef.current && !settingsRef.current.contains(target)) {
        setSettingsOpen(false)
      }
      if (calendarOpen && calendarRef.current && !calendarRef.current.contains(target)) {
        setCalendarOpen(false)
      }
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSettingsOpen(false)
        setCalendarOpen(false)
      }
    }

    document.addEventListener('mousedown', handleMouseDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleMouseDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [settingsOpen, calendarOpen])

  // Fetch month occupancy when custom calendar is open
  const monthActorRole = scheduleState.data?.actor?.role
  const monthMyBarberId = scheduleState.data?.actor?.barberProfileId ?? null
  const monthAllBarbers = scheduleState.data?.barbers ?? []
  const monthBarberScopeKey =
    viewMode === 'week' && weekBarberId
      ? `single:${weekBarberId}`
      : monthActorRole === 'barber' && onlyMySchedule && monthMyBarberId
        ? `single:${monthMyBarberId}`
        : monthActorRole !== 'barber' &&
            settings.hiddenBarberIds.length > 0 &&
            monthAllBarbers.length > 0
          ? `list:${monthAllBarbers
              .filter((b) => !settings.hiddenBarberIds.includes(b.id))
              .map((b) => b.id)
              .join(',')}`
          : 'all'

  useEffect(() => {
    if (!calendarOpen) return
    const controller = new AbortController()
    const params = new URLSearchParams({
      mode: 'month',
      date: `${calendarMonth}-01`,
    })
    if (monthBarberScopeKey.startsWith('single:')) {
      params.set('barberId', monthBarberScopeKey.slice(7))
    } else if (monthBarberScopeKey.startsWith('list:')) {
      const ids = monthBarberScopeKey.slice(5)
      if (ids) params.set('barberIds', ids)
    }

    fetch(`/api/admin/schedule?${params.toString()}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((res) => res.json())
      .then((json: { days?: Record<string, { occupancyPercent: number; isWorkingDay: boolean }> }) => {
        if (!controller.signal.aborted) {
          setMonthOccupancy(json.days ?? {})
          setMonthLoading(false)
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setMonthLoading(false)
      })

    return () => controller.abort()
  }, [calendarOpen, calendarMonth, monthBarberScopeKey])

  // Load persisted journal settings after hydration
  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        const raw = localStorage.getItem(SETTINGS_STORAGE_KEY)
        if (!raw) return
        const parsed = JSON.parse(raw) as { granularity?: number; hiddenBarberIds?: number[] }
        setSettings({
          granularity: parsed.granularity === 15 ? 15 : 30,
          hiddenBarberIds: Array.isArray(parsed.hiddenBarberIds)
            ? parsed.hiddenBarberIds.filter((x) => typeof x === 'number')
            : [],
        })
      } catch {
        // Ignore invalid localStorage
      }
    }, 0)
    return () => window.clearTimeout(id)
  }, [])

  const { granularity, hiddenBarberIds } = settings

  const updateSettings = (next: { granularity?: Granularity; hiddenBarberIds?: number[] }) => {
    const merged = {
      granularity: next.granularity ?? settings.granularity,
      hiddenBarberIds: next.hiddenBarberIds ?? settings.hiddenBarberIds,
    }
    setSettings(merged)
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(merged))
    } catch {
      // Ignore storage quota errors
    }
  }

  // Quick-create modal state
  const [createModal, setCreateModal] = useState<{
    barberId: number
    date: string
    startTime: string
    tab: 'appointment' | 'blocked-slot'
  } | null>(null)
  const [createServiceIds, setCreateServiceIds] = useState<number[]>([])
  const [activeClientField, setActiveClientField] = useState<'name' | 'phone' | null>(null)
  const [clientResults, setClientResults] = useState<CrmClientSearchItem[]>([])
  const [selectedCrmClient, setSelectedCrmClient] = useState<CrmClientSearchItem | null>(null)
  const clientAutocompleteRef = useRef<HTMLDivElement | null>(null)
  const [createName, setCreateName] = useState('')
  const [createPhone, setCreatePhone] = useState('')
  const [createTelegram, setCreateTelegram] = useState('')
  const [createNotes, setCreateNotes] = useState('')
  const [createColor, setCreateColor] = useState<AppointmentColor>('default')
  const [blockEndTime, setBlockEndTime] = useState('14:00')
  const [blockReason, setBlockReason] = useState('Перерва')
  const [modalError, setModalError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Visit details modal state
  const [selectedAppt, setSelectedAppt] = useState<ScheduleAppointment | null>(null)
  const [editNotes, setEditNotes] = useState('')
  const [clientOrders, setClientOrders] = useState<OpenClientOrder[]>([])
  const [completingOrderId, setCompletingOrderId] = useState<number | null>(null)
  const [editClientNotes, setEditClientNotes] = useState('')
  const [rescheduleBarberId, setRescheduleBarberId] = useState<number>(0)
  const [rescheduleTime, setRescheduleTime] = useState('10:00')

  // Live client autocomplete on Name / Phone inside Quick Create modal
  useEffect(() => {
    if (!createModal || createModal.tab !== 'appointment' || !activeClientField || selectedCrmClient) {
      return
    }
    const raw = activeClientField === 'name' ? createName : createPhone
    const q = raw.trim()
    const meetsThreshold =
      activeClientField === 'name' ? q.length >= 2 : q.replace(/\D/g, '').length >= 3 || q.length >= 3
    if (!meetsThreshold) return

    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      fetch(`/api/admin/clients?q=${encodeURIComponent(q)}`, {
        cache: 'no-store',
        signal: controller.signal,
      })
        .then((res) => (res.ok ? (res.json() as Promise<{ clients: CrmClientSearchItem[] }>) : null))
        .then((json) => {
          if (!controller.signal.aborted && json) {
            setClientResults(json.clients ?? [])
          }
        })
        .catch(() => {})
    }, 200)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [createModal, activeClientField, createName, createPhone, selectedCrmClient])

  // Close client autocomplete dropdown on outside click or Escape
  useEffect(() => {
    if (!activeClientField) return
    const handleMouseDown = (e: MouseEvent) => {
      if (
        clientAutocompleteRef.current &&
        !clientAutocompleteRef.current.contains(e.target as Node)
      ) {
        setActiveClientField(null)
        setClientResults([])
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveClientField(null)
        setClientResults([])
      }
    }
    document.addEventListener('mousedown', handleMouseDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleMouseDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [activeClientField])

  const listRange = useMemo(() => {
    if (listRangeMode === 'week') return getWeekBounds(date)
    if (listRangeMode === 'month') return getMonthBounds(date)
    if (listRangeMode === 'custom') return { from: customFrom, to: customTo }
    return { from: date, to: date }
  }, [listRangeMode, date, customFrom, customTo])

  const apiMode =
    viewMode === 'week'
      ? 'week'
      : viewMode === 'list' && listRangeMode !== 'day'
        ? 'range'
        : 'day'
  const requestKey =
    apiMode === 'range'
      ? `range:${listRange.from}:${listRange.to}:${refreshTick}`
      : `${apiMode}:${date}:${weekBarberId ?? 'auto'}:${refreshTick}`

  useEffect(() => {
    const controller = new AbortController()
    const params =
      apiMode === 'range'
        ? new URLSearchParams({
            mode: 'range',
            date,
            from: listRange.from,
            to: listRange.to,
          })
        : new URLSearchParams({ mode: apiMode, date })
    if (apiMode === 'week' && weekBarberId) {
      params.set('barberId', String(weekBarberId))
    }

    fetch(`/api/admin/schedule?${params.toString()}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (res) => {
        const json = (await res.json()) as ScheduleData & { error?: string }
        if (controller.signal.aborted) return
        if (!res.ok) {
          setScheduleState((prev) => ({
            key: requestKey,
            data: prev.data,
            error: json.error || 'Не вдалося завантажити журнал.',
          }))
          return
        }
        setScheduleState({ key: requestKey, data: json, error: null })
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return
        if (controller.signal.aborted) return
        setScheduleState((prev) => ({
          key: requestKey,
          data: prev.data,
          error: 'Помилка зʼєднання з сервером.',
        }))
      })

    return () => controller.abort()
  }, [apiMode, date, listRange.from, listRange.to, weekBarberId, requestKey])

  const data = scheduleState.data
  const loading = scheduleState.key !== requestKey
  const loadError = scheduleState.error

  const reloadSchedule = useCallback(() => {
    setRefreshTick((t) => t + 1)
  }, [])

  const handleQuickComplete = useCallback(
    async (appointmentId: number) => {
      try {
        const res = await fetch('/api/admin/schedule', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ appointmentId, status: 'completed' }),
        })
        if (res.ok) {
          reloadSchedule()
        }
      } catch {
        // Reload still syncs state if needed
      }
    },
    [reloadSchedule],
  )

  // Pre-fill Create Appointment modal when navigated from Clients table (?clientId=...)
  const queryClientId = searchParams.get('clientId')
  useEffect(() => {
    if (!queryClientId || !/^\d+$/.test(queryClientId)) return
    if (!data || data.barbers.length === 0) return
    if (handledClientIdRef.current === queryClientId) return

    handledClientIdRef.current = queryClientId
    const controller = new AbortController()

    fetch(`/api/admin/clients?id=${queryClientId}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((res) => (res.ok ? (res.json() as Promise<{ client?: CrmClientSearchItem }>) : null))
      .then((json) => {
        if (controller.signal.aborted || !json?.client) return
        const c = json.client
        const targetBarberId =
          (data.actor?.role === 'barber' ? data.actor.barberProfileId : null) ??
          data.barbers[0].id
        const firstSvc =
          data.services.find((s) => s.barberIds.includes(targetBarberId)) ?? data.services[0]

        setCreateServiceIds(firstSvc ? [firstSvc.id] : [])
        setActiveClientField(null)
        setClientResults([])
        setSelectedCrmClient(c)
        setCreateName(c.name)
        setCreatePhone(c.phone)
        setCreateTelegram('')
        setCreateNotes('')
        setCreateColor('default')
        setBlockEndTime('13:00')
        setBlockReason('Перерва')
        setModalError(null)
        setCreateModal({ barberId: targetBarberId, date, startTime: '12:00', tab: 'appointment' })
        router.replace('/admin/schedule')
      })
      .catch(() => {})

    return () => controller.abort()
  }, [queryClientId, data, date, router])

  const slotHeightPx = granularity === 15 ? 34 : 58
  const totalSlots = (GRID_END_MINUTES - GRID_START_MINUTES) / granularity
  const timeSlots = useMemo(
    () =>
      Array.from({ length: totalSlots }, (_, i) => {
        const mins = GRID_START_MINUTES + i * granularity
        return {
          minutes: mins,
          label: formatTimeFromMinutes(mins),
          isHour: mins % 60 === 0,
        }
      }),
    [totalSlots, granularity],
  )

  const kyivNow = getKyivNow()
  const isToday = date === kyivNow.dateStr
  const nowOffsetPx =
    kyivNow.minutes >= GRID_START_MINUTES && kyivNow.minutes <= GRID_END_MINUTES
      ? ((kyivNow.minutes - GRID_START_MINUTES) / granularity) * slotHeightPx
      : null

  const formattedHeaderDate = useMemo(() => {
    if (viewMode === 'list' && listRangeMode === 'month') {
      const [y, m] = date.split('-').map(Number)
      return new Intl.DateTimeFormat('uk-UA', {
        timeZone: 'Europe/Kyiv',
        month: 'long',
        year: 'numeric',
      }).format(new Date(Date.UTC(y, m - 1, 15, 12, 0, 0)))
    }
    if (viewMode === 'list' && (listRangeMode === 'week' || listRangeMode === 'custom')) {
      return `${listRange.from.split('-').reverse().join('.')} – ${listRange.to.split('-').reverse().join('.')}`
    }
    const [y, m, d] = date.split('-').map(Number)
    return new Intl.DateTimeFormat('uk-UA', {
      timeZone: 'Europe/Kyiv',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }).format(new Date(Date.UTC(y, m - 1, d, 12, 0, 0)))
  }, [date, viewMode, listRangeMode, listRange.from, listRange.to])

  const stepPeriod = (dir: -1 | 1) => {
    if (viewMode === 'week') {
      setDate((d) => shiftDate(d, dir * 7))
      return
    }
    if (viewMode === 'list') {
      if (listRangeMode === 'week') {
        setDate((d) => shiftDate(d, dir * 7))
        return
      }
      if (listRangeMode === 'month') {
        setDate((d) => `${shiftMonthStr(d.slice(0, 7), dir)}-01`)
        return
      }
      if (listRangeMode === 'custom') {
        const span = Math.max(1, getSpanDays(customFrom, customTo))
        setCustomFrom((f) => shiftDate(f, dir * span))
        setCustomTo((t) => shiftDate(t, dir * span))
        setRangeHint(null)
        return
      }
    }
    setDate((d) => shiftDate(d, dir))
  }

  const openCreateModal = (
    barberId: number,
    targetDate: string,
    startTime: string,
    prefill?: {
      serviceIds?: number[]
      clientId?: number | null
      clientName?: string
      clientPhone?: string
      clientTelegram?: string | null
      notes?: string | null
      color?: AppointmentColor
    },
  ) => {
    const firstSvc =
      data?.services.find((s) => s.barberIds.includes(barberId)) ?? data?.services[0]
    setCreateServiceIds(
      prefill?.serviceIds && prefill.serviceIds.length > 0
        ? prefill.serviceIds
        : firstSvc
          ? [firstSvc.id]
          : [],
    )
    setActiveClientField(null)
    setClientResults([])
    setSelectedCrmClient(null)
    setCreateName(prefill?.clientName ?? '')
    setCreatePhone(prefill?.clientPhone ?? '')
    setCreateTelegram(prefill?.clientTelegram ?? '')
    setCreateNotes(prefill?.notes ?? '')
    setCreateColor(prefill?.color ?? 'default')
    const endMins = Math.min(timeToMinutes(startTime) + 60, GRID_END_MINUTES)
    setBlockEndTime(formatTimeFromMinutes(endMins))
    setBlockReason('Перерва')
    setModalError(null)
    setCreateModal({ barberId, date: targetDate, startTime, tab: 'appointment' })
  }

  const openApptModal = (appt: ScheduleAppointment) => {
    setSelectedAppt(appt)
    setEditNotes(appt.notes ?? '')
    setEditClientNotes(appt.clientNotes ?? '')
    setRescheduleBarberId(appt.barberId)
    setRescheduleTime(appt.localStartTime)
    setModalError(null)
    setClientOrders([])
  }

  useEffect(() => {
    if (!selectedAppt || (!selectedAppt.clientId && !selectedAppt.clientPhone)) return
    let cancelled = false
    const params = new URLSearchParams()
    if (selectedAppt.clientId) params.set('clientId', String(selectedAppt.clientId))
    if (selectedAppt.clientPhone) params.set('phone', selectedAppt.clientPhone)

    fetch(`/api/admin/orders?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : { orders: [] }))
      .then((data: { orders?: OpenClientOrder[] }) => {
        if (!cancelled) {
          setClientOrders(Array.isArray(data.orders) ? data.orders : [])
        }
      })
      .catch(() => {
        if (!cancelled) setClientOrders([])
      })

    return () => {
      cancelled = true
    }
  }, [selectedAppt])

  const handleDuplicateAppt = () => {
    if (!selectedAppt) return
    const copy = selectedAppt
    setSelectedAppt(null)
    openCreateModal(copy.barberId, shiftDate(copy.localDate || date, 7), copy.localStartTime, {
      serviceIds: copy.serviceIds.length > 0 ? copy.serviceIds : [copy.serviceId],
      clientId: copy.clientId,
      clientName: copy.clientName,
      clientPhone: copy.clientPhone,
      clientTelegram: copy.clientTelegram,
      notes: copy.notes,
      color: copy.color,
    })
  }

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!createModal) return
    if (createModal.tab === 'appointment' && createServiceIds.length === 0) {
      setModalError('Оберіть хоча б одну послугу.')
      return
    }
    setSaving(true)
    setModalError(null)

    try {
      const payload =
        createModal.tab === 'appointment'
          ? {
              kind: 'appointment',
              barberId: createModal.barberId,
              serviceIds: createServiceIds,
              ...(selectedCrmClient ? { clientId: selectedCrmClient.id } : {}),
              date: createModal.date,
              startTime: createModal.startTime,
              clientName: createName,
              clientPhone: createPhone,
              clientTelegram: createTelegram,
              notes: createNotes,
              color: createColor,
              status: 'confirmed',
            }
          : {
              kind: 'blocked-slot',
              barberId: createModal.barberId,
              date: createModal.date,
              startTime: createModal.startTime,
              endTime: blockEndTime,
              reason: blockReason,
            }

      const res = await fetch('/api/admin/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = (await res.json()) as { error?: string }
      if (!res.ok) {
        setModalError(json.error || 'Не вдалося зберегти.')
        return
      }
      setCreateModal(null)
      reloadSchedule()
    } catch {
      setModalError('Помилка мережі.')
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteBlocked = async (blockedSlotId: number) => {
    await fetch(`/api/admin/schedule?blockedSlotId=${blockedSlotId}`, { method: 'DELETE' })
    reloadSchedule()
  }

  const handlePatchAppointment = async (patch: Record<string, unknown>, closeOnSuccess = true) => {
    if (!selectedAppt) return
    setSaving(true)
    setModalError(null)
    try {
      const res = await fetch('/api/admin/schedule', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointmentId: selectedAppt.id, ...patch }),
      })
      const json = (await res.json()) as { error?: string }
      if (!res.ok) {
        setModalError(json.error || 'Не вдалося оновити запис.')
        return
      }
      if (typeof patch.color === 'string') {
        setSelectedAppt((prev) =>
          prev ? { ...prev, color: patch.color as AppointmentColor } : null,
        )
      }
      if (closeOnSuccess) setSelectedAppt(null)
      reloadSchedule()
    } catch {
      setModalError('Помилка мережі.')
    } finally {
      setSaving(false)
    }
  }

  const isBarberRole = data?.actor?.role === 'barber'
  const myBarberId = data?.actor?.barberProfileId ?? null
  const allBarbers = useMemo(() => data?.barbers ?? [], [data?.barbers])

  const visibleBarbers = useMemo(() => {
    if (isBarberRole && onlyMySchedule && myBarberId) {
      return allBarbers.filter((b) => b.id === myBarberId)
    }
    const filtered = allBarbers.filter((b) => !hiddenBarberIds.includes(b.id))
    return filtered.length > 0 ? filtered : allBarbers
  }, [allBarbers, hiddenBarberIds, isBarberRole, onlyMySchedule, myBarberId])

  const activeWeekBarberId =
    weekBarberId ?? data?.selectedBarberId ?? (isBarberRole ? myBarberId : null) ?? allBarbers[0]?.id ?? 0
  const activeWeekBarber = allBarbers.find((b) => b.id === activeWeekBarberId) ?? null
  const weekDays = useMemo(() => data?.weekDays ?? [], [data?.weekDays])
  const hasScheduleData = Boolean(data) && allBarbers.length > 0

  // Auto-scroll to current time (when viewing today) or 10:00 (other days)
  useEffect(() => {
    if (viewMode === 'list' || !hasScheduleData || !gridScrollRef.current) return

    const viewingToday =
      viewMode === 'day' ? isToday : weekDays.includes(kyivNow.dateStr)

    if (viewingToday && nowOffsetPx !== null) {
      gridScrollRef.current.scrollTop = Math.max(0, nowOffsetPx - 120)
    } else {
      const tenAmOffsetPx = ((10 * 60 - GRID_START_MINUTES) / granularity) * slotHeightPx
      gridScrollRef.current.scrollTop = tenAmOffsetPx
    }
  }, [viewMode, date, granularity, slotHeightPx, isToday, nowOffsetPx, weekDays, kyivNow.dateStr, hasScheduleData])

  const dayColumnsStyle = {
    gridTemplateColumns: `64px repeat(${Math.max(visibleBarbers.length, 1)}, minmax(180px, 1fr))`,
  }
  const weekColumnsStyle = {
    gridTemplateColumns: `64px repeat(7, minmax(135px, 1fr))`,
  }

  const renderApptCard = (appt: ScheduleAppointment) => {
    const sMins = Math.max(timeToMinutes(appt.localStartTime), GRID_START_MINUTES)
    const eMins = Math.min(timeToMinutes(appt.localEndTime), GRID_END_MINUTES)
    const durationMinutes = Math.max(eMins - sMins, appt.serviceDuration)
    const isShortSlot = durationMinutes <= 30
    const isCompact = durationMinutes <= 45
    const top = ((sMins - GRID_START_MINUTES) / granularity) * slotHeightPx
    const height = Math.max(
      ((Math.max(eMins, sMins + granularity) - sMins) / granularity) * slotHeightPx - 2,
      50,
    )

    const cardTitle = `${appt.localStartTime}–${appt.localEndTime} · ${appt.clientName} · ${appt.serviceTitle} · ${STATUS_LABELS[appt.status]}`
    const colorClass = styles[`color_${appt.color ?? 'default'}`]
    const apptBarber = allBarbers.find((b) => b.id === appt.barberId)
    const bufferMins =
      appt.status !== 'cancelled' && appt.status !== 'no_show'
        ? Math.max(0, apptBarber?.bufferMinutes ?? 0)
        : 0
    const bufferHeight = bufferMins > 0 ? Math.max(8, (bufferMins / granularity) * slotHeightPx - 2) : 0

    return (
      <div key={`appt-${appt.id}`}>
        <button
          type="button"
          title={cardTitle}
          onClick={(e) => {
            e.stopPropagation()
            openApptModal(appt)
          }}
          className={`${styles.apptCard} ${styles[`status_${appt.status}`]} ${colorClass} ${isShortSlot ? styles.apptCardShort : ''}`}
          style={{ top: `${top + 1}px`, height: `${height}px` }}
        >
          <div className={styles.apptHeader}>
            <span className={styles.apptTime}>
              {appt.localStartTime}–{appt.localEndTime}
            </span>
            <span className={styles.apptStatusPill}>{STATUS_LABELS[appt.status]}</span>
          </div>
          <div className={`${styles.apptBody} ${isCompact ? '' : styles.apptBodyStandard}`}>
            <div className={styles.apptClient}>
              <span className={styles.apptClientName}>{appt.clientName}</span>
              {appt.isNewClient && <span className={styles.newBadge}>NEW</span>}
            </div>
            <div className={styles.apptService}>
              {appt.serviceTitle}
              {appt.servicePrice !== null ? ` · ${appt.servicePrice} ₴` : ''}
            </div>
            {!isShortSlot && appt.canEdit && appt.clientPhone && (
              <div className={styles.apptPhone}>{appt.clientPhone}</div>
            )}
            {!isCompact && appt.canEdit && appt.notes && (
              <div className={styles.apptNotes}>{appt.notes}</div>
            )}
          </div>
        </button>
        {bufferHeight > 0 && (
          <div
            className={styles.bufferTail}
            title={`Перерва після візиту: +${bufferMins} хв`}
            style={{ top: `${top + height + 2}px`, height: `${bufferHeight}px` }}
          >
            +{bufferMins} хв
          </div>
        )}
      </div>
    )
  }

  const renderBlockedCard = (blk: ScheduleBlockedSlot) => {
    const sMins = Math.max(timeToMinutes(blk.localStartTime), GRID_START_MINUTES)
    const eMins = Math.min(timeToMinutes(blk.localEndTime), GRID_END_MINUTES)
    if (eMins <= sMins) return null
    const top = ((sMins - GRID_START_MINUTES) / granularity) * slotHeightPx
    const height = Math.max(
      ((eMins - sMins) / granularity) * slotHeightPx - 2,
      24,
    )

    return (
      <div
        key={`blk-${blk.id}`}
        className={styles.blockedCard}
        style={{ top: `${top + 1}px`, height: `${height}px` }}
      >
        <span>
          🚫 {blk.localStartTime}–{blk.localEndTime}
          {blk.reason ? ` · ${blk.reason}` : ''}
        </span>
        {blk.canEdit && (
          <button
            type="button"
            className={styles.blockedDeleteBtn}
            title="Видалити блокування"
            onClick={(e) => {
              e.stopPropagation()
              void handleDeleteBlocked(blk.id)
            }}
          >
            ×
          </button>
        )}
      </div>
    )
  }

  return (
    <div className={styles.wrapper}>
      <div className={styles.topBar}>
        <div className={styles.dateControls}>
          <button
            type="button"
            className={`${styles.btn} ${isToday ? styles.btnPrimary : ''}`}
            onClick={() => {
              setDate(kyivNow.dateStr)
              if (viewMode === 'list' && listRangeMode === 'custom') {
                setCustomFrom(kyivNow.dateStr)
                setCustomTo(shiftDate(kyivNow.dateStr, 6))
                setRangeHint(null)
              }
            }}
          >
            Сьогодні
          </button>
          <button
            type="button"
            className={styles.btn}
            aria-label="Попередній"
            onClick={() => stepPeriod(-1)}
          >
            ←
          </button>
          <div className={styles.calendarWrap} ref={calendarRef}>
            <button
              type="button"
              className={styles.btn}
              aria-label="Обрати дату в календарі"
              onClick={() => {
                if (!calendarOpen) {
                  setCalendarMonth(date.slice(0, 7))
                  setMonthLoading(true)
                }
                setCalendarOpen((o) => !o)
              }}
            >
              📅 {date.split('-').reverse().join('.')}
            </button>

            {calendarOpen && (
              <div className={styles.calendarPopover}>
                <div className={styles.calendarHeader}>
                  <button
                    type="button"
                    className={styles.btn}
                    onClick={() => {
                      setMonthLoading(true)
                      setCalendarMonth((m) => shiftMonthStr(m, -1))
                    }}
                  >
                    ←
                  </button>
                  <span className={styles.calendarMonthTitle}>
                    {new Intl.DateTimeFormat('uk-UA', {
                      timeZone: 'Europe/Kyiv',
                      month: 'long',
                      year: 'numeric',
                    }).format(
                      new Date(
                        Date.UTC(
                          Number(calendarMonth.split('-')[0]),
                          Number(calendarMonth.split('-')[1]) - 1,
                          15,
                        ),
                      ),
                    )}
                  </span>
                  <button
                    type="button"
                    className={styles.btn}
                    onClick={() => {
                      setMonthLoading(true)
                      setCalendarMonth((m) => shiftMonthStr(m, 1))
                    }}
                  >
                    →
                  </button>
                </div>

                <div className={styles.calendarWeekdays}>
                  {WEEKDAY_HEADERS_UK.map((wd) => (
                    <span key={wd}>{wd}</span>
                  ))}
                </div>

                <div className={styles.calendarGrid} style={{ opacity: monthLoading ? 0.6 : 1 }}>
                  {(() => {
                    const [y, m] = calendarMonth.split('-').map(Number)
                    const firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
                    const leadingBlanks = firstDow === 0 ? 6 : firstDow - 1
                    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate()
                    const radius = 14
                    const circumference = 2 * Math.PI * radius

                    return (
                      <>
                        {Array.from({ length: leadingBlanks }).map((_, i) => (
                          <span key={`blank-${i}`} />
                        ))}
                        {Array.from({ length: daysInMonth }, (_, idx) => {
                          const dayNum = idx + 1
                          const dayStr = `${calendarMonth}-${String(dayNum).padStart(2, '0')}`
                          const info = monthOccupancy[dayStr]
                          const pct = info?.occupancyPercent ?? 0
                          const isWorking = info?.isWorkingDay ?? true
                          const ringColor = getRingColor(pct, isWorking)
                          const dashOffset = circumference * (1 - pct / 100)

                          return (
                            <button
                              key={dayStr}
                              type="button"
                              title={
                                isWorking
                                  ? `${dayStr}: завантаженість ${pct}%`
                                  : `${dayStr}: вихідний`
                              }
                              onClick={() => {
                                setDate(dayStr)
                                setCalendarOpen(false)
                              }}
                              className={`${styles.calendarDayBtn} ${
                                dayStr === date ? styles.calendarDayActive : ''
                              } ${!isWorking ? styles.calendarDayOff : ''}`}
                            >
                              <svg className={styles.ringSvg} viewBox="0 0 36 36" aria-hidden="true">
                                <circle
                                  cx="18"
                                  cy="18"
                                  r={radius}
                                  fill="none"
                                  stroke="rgba(161, 161, 170, 0.22)"
                                  strokeWidth="2.5"
                                />
                                {ringColor && (
                                  <circle
                                    cx="18"
                                    cy="18"
                                    r={radius}
                                    fill="none"
                                    stroke={ringColor}
                                    strokeWidth="2.5"
                                    strokeLinecap="round"
                                    strokeDasharray={circumference}
                                    strokeDashoffset={dashOffset}
                                  />
                                )}
                              </svg>
                              <span>{dayNum}</span>
                            </button>
                          )
                        })}
                      </>
                    )
                  })()}
                </div>
              </div>
            )}
          </div>
          <button
            type="button"
            className={styles.btn}
            aria-label="Наступний"
            onClick={() => stepPeriod(1)}
          >
            →
          </button>
          <span className={styles.dateLabel}>{formattedHeaderDate}</span>
        </div>

        <div className={styles.controlsRight}>
          <Link href="/admin/work-schedule" className={styles.btn}>
            🕒 Графік роботи
          </Link>
          <div className={styles.segmented} role="tablist" aria-label="Режим перегляду">
            {(
              [
                { key: 'day', label: 'День' },
                { key: 'list', label: 'Перелік' },
                { key: 'week', label: 'Тиждень' },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={viewMode === item.key}
                className={`${styles.segBtn} ${viewMode === item.key ? styles.segBtnActive : ''}`}
                onClick={() => setViewMode(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {viewMode === 'week' && allBarbers.length > 0 && (
            <select
              className={styles.dateInput}
              aria-label="Майстер для тижня"
              value={activeWeekBarberId}
              onChange={(e) => setWeekBarberId(Number(e.target.value))}
            >
              {allBarbers.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}

          {isBarberRole && viewMode !== 'week' && (
            <div className={styles.segmented}>
              <button
                type="button"
                className={`${styles.segBtn} ${!onlyMySchedule ? styles.segBtnActive : ''}`}
                onClick={() => setOnlyMySchedule(false)}
              >
                Весь зал
              </button>
              <button
                type="button"
                className={`${styles.segBtn} ${onlyMySchedule ? styles.segBtnActive : ''}`}
                onClick={() => setOnlyMySchedule(true)}
              >
                Мій графік
              </button>
            </div>
          )}

          <label className={styles.toggleLabel}>
            <input
              type="checkbox"
              checked={showCancelled}
              onChange={(e) => setShowCancelled(e.target.checked)}
            />
            Скасовані
          </label>

          <div className={styles.settingsWrap} ref={settingsRef}>
            <button
              type="button"
              className={styles.btn}
              onClick={() => setSettingsOpen((o) => !o)}
            >
              ⚙ Налаштування
            </button>
            {settingsOpen && (
              <div className={styles.settingsPopover}>
                <p className={styles.popoverSectionTitle}>Кратність сітки</p>
                <div className={styles.segmented} style={{ width: '100%', marginBottom: '12px' }}>
                  {([15, 30] as const).map((step) => (
                    <button
                      key={step}
                      type="button"
                      style={{ flex: 1 }}
                      className={`${styles.segBtn} ${granularity === step ? styles.segBtnActive : ''}`}
                      onClick={() => updateSettings({ granularity: step })}
                    >
                      {step} хв
                    </button>
                  ))}
                </div>

                {data?.actor?.barberProfileId && (
                  <div style={{ marginBottom: '12px' }}>
                    <p className={styles.popoverSectionTitle}>Перерва між записами (хв)</p>
                    <select
                      className={styles.select}
                      disabled={savingBuffer}
                      value={
                        allBarbers.find((b) => b.id === data.actor?.barberProfileId)?.bufferMinutes ??
                        0
                      }
                      onChange={async (e) => {
                        const nextVal = Number(e.target.value)
                        setSavingBuffer(true)
                        try {
                          const res = await fetch('/api/admin/my-barber', {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ bufferMinutes: nextVal }),
                          })
                          if (res.ok) {
                            reloadSchedule()
                          }
                        } finally {
                          setSavingBuffer(false)
                        }
                      }}
                    >
                      {[0, 5, 10, 15, 20, 30].map((mins) => (
                        <option key={mins} value={mins}>
                          {mins === 0 ? 'Без перерви (0 хв)' : `${mins} хв`}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {!isBarberRole && allBarbers.length > 0 && (
                  <>
                    <p className={styles.popoverSectionTitle}>Фільтр майстрів</p>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <label className={styles.toggleLabel}>
                        <input
                          type="checkbox"
                          checked={hiddenBarberIds.length === 0}
                          onChange={() => updateSettings({ hiddenBarberIds: [] })}
                        />
                        Усі майстри
                      </label>
                      {allBarbers.map((b) => {
                        const checked = !hiddenBarberIds.includes(b.id)
                        return (
                          <label key={b.id} className={styles.toggleLabel}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                const next = checked
                                  ? [...hiddenBarberIds, b.id]
                                  : hiddenBarberIds.filter((id) => id !== b.id)
                                updateSettings({ hiddenBarberIds: next })
                              }}
                            />
                            {b.name}
                          </label>
                        )
                      })}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {data && (
            <div className={styles.kpiRow}>
              <div className={styles.kpiPill}>
                <span>Записи:</span>
                <span className={styles.kpiValue}>{data.summary.totalActive}</span>
              </div>
              <div className={styles.kpiPill}>
                <span>Очікують:</span>
                <span className={styles.kpiValue}>{data.summary.pendingCount}</span>
              </div>
              <div className={styles.kpiPill}>
                <span>Виручка:</span>
                <span className={styles.kpiValue}>
                  {new Intl.NumberFormat('uk-UA').format(data.summary.expectedRevenue)} ₴
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Quick 7-Day Week Strip (hidden in Week mode and multi-day List mode) */}
      {weekDays.length === 7 &&
        (viewMode === 'day' || (viewMode === 'list' && listRangeMode === 'day')) && (
          <div className={styles.weekStrip}>
          {weekDays.map((dayStr) => {
            const active = dayStr === date
            const today = dayStr === kyivNow.dateStr
            return (
              <button
                key={dayStr}
                type="button"
                onClick={() => setDate(dayStr)}
                className={`${styles.weekPill} ${active ? styles.weekPillActive : ''} ${
                  today ? styles.weekPillToday : ''
                }`}
              >
                <span>{formatWeekPill(dayStr)}</span>
              </button>
            )
          })}
        </div>
      )}

      {loadError && <div className={styles.errorBox}>{loadError}</div>}

      {loading && !data ? (
        <div className={styles.emptyState}>Завантаження журналу…</div>
      ) : allBarbers.length === 0 ? (
        <div className={styles.emptyState}>
          Немає активних барберів. Додайте майстрів у розділі «Барбери».
        </div>
      ) : viewMode === 'list' ? (
        <div className={styles.listWrap}>
          <div className={styles.listSubBar}>
            <div className={styles.segmented} role="tablist" aria-label="Період переліку">
              {(
                [
                  { key: 'day', label: 'День' },
                  { key: 'week', label: 'Тиждень' },
                  { key: 'month', label: 'Місяць' },
                  { key: 'custom', label: 'Період' },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={listRangeMode === item.key}
                  className={`${styles.segBtn} ${listRangeMode === item.key ? styles.segBtnActive : ''}`}
                  onClick={() => {
                    setListRangeMode(item.key)
                    setRangeHint(null)
                    if (item.key === 'custom') {
                      setCustomFrom(date)
                      setCustomTo(shiftDate(date, 6))
                    }
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {listRangeMode === 'custom' && (
              <div className={styles.listCustomInputs}>
                <label>
                  З{' '}
                  <input
                    type="date"
                    className={styles.dateInput}
                    value={customFrom}
                    onChange={(e) => {
                      const nextFrom = e.target.value
                      if (!nextFrom) return
                      setCustomFrom(nextFrom)
                      if (nextFrom > customTo) {
                        setCustomTo(nextFrom)
                        setRangeHint(null)
                      } else if (getSpanDays(nextFrom, customTo) > 31) {
                        setCustomTo(shiftDate(nextFrom, 30))
                        setRangeHint('Максимум 31 день — гортайте стрілками ← →')
                      } else {
                        setRangeHint(null)
                      }
                    }}
                  />
                </label>
                <label>
                  По{' '}
                  <input
                    type="date"
                    className={styles.dateInput}
                    value={customTo}
                    onChange={(e) => {
                      const nextTo = e.target.value
                      if (!nextTo) return
                      if (nextTo < customFrom) {
                        setCustomFrom(nextTo)
                        setCustomTo(nextTo)
                        setRangeHint(null)
                      } else if (getSpanDays(customFrom, nextTo) > 31) {
                        setCustomTo(shiftDate(customFrom, 30))
                        setRangeHint('Максимум 31 день — гортайте стрілками ← →')
                      } else {
                        setCustomTo(nextTo)
                        setRangeHint(null)
                      }
                    }}
                  />
                </label>
                {rangeHint && <span className={styles.rangeHint}>{rangeHint}</span>}
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
              <input
                type="search"
                className={styles.input}
                style={{ width: '200px', height: '34px', fontSize: '12.5px' }}
                value={listSearchQuery}
                onChange={(e) => setListSearchQuery(e.target.value)}
                placeholder="Ім'я або телефон..."
                aria-label="Пошук клієнта в переліку"
              />
              <select
                className={styles.select}
                style={{ width: 'auto', height: '34px', fontSize: '12.5px' }}
                value={listStatusFilter}
                onChange={(e) =>
                  setListStatusFilter(e.target.value as 'all' | AppointmentStatus)
                }
                aria-label="Фільтр статусу"
              >
                <option value="all">Усі статуси</option>
                <option value="pending">Очікує</option>
                <option value="confirmed">Підтверджено</option>
                <option value="completed">Завершено</option>
                <option value="no_show">Не з&apos;явився</option>
              </select>
            </div>
          </div>

          {(() => {
            const isMultiDay = listRangeMode !== 'day'
            const q = listSearchQuery.trim().toLowerCase()
            const qDigits = q.replace(/\D/g, '')
            const filteredAppts = (data?.appointments ?? []).filter((a) => {
              const inDate = isMultiDay
                ? a.localDate >= listRange.from && a.localDate <= listRange.to
                : a.localDate === date
              if (!inDate) return false
              if (!showCancelled && a.status === 'cancelled') return false
              if (listStatusFilter !== 'all' && a.status !== listStatusFilter) return false
              if (q) {
                const nameMatch = a.clientName.toLowerCase().includes(q)
                const phoneMatch =
                  a.clientPhone.toLowerCase().includes(q) ||
                  (qDigits.length >= 3 && a.clientPhone.replace(/\D/g, '').includes(qDigits))
                if (!nameMatch && !phoneMatch) return false
              }
              return true
            })
            const filteredBlocks = (data?.blockedSlots ?? []).filter((b) =>
              isMultiDay
                ? b.localDate >= listRange.from && b.localDate <= listRange.to
                : b.localDate === date,
            )
            const barberMap = new Map(allBarbers.map((b) => [b.id, b.name]))

            type ListEntry =
              | { kind: 'appt'; localDate: string; startMs: number; item: ScheduleAppointment }
              | { kind: 'blk'; localDate: string; startMs: number; item: ScheduleBlockedSlot }

            const merged: ListEntry[] = [
              ...filteredAppts.map((item) => ({
                kind: 'appt' as const,
                localDate: item.localDate,
                startMs: new Date(item.startTime).getTime(),
                item,
              })),
              ...filteredBlocks.map((item) => ({
                kind: 'blk' as const,
                localDate: item.localDate,
                startMs: new Date(item.startTime).getTime(),
                item,
              })),
            ].sort((a, b) => a.startMs - b.startMs)

            if (merged.length === 0) {
              return (
                <div className={styles.emptyState}>
                  {isMultiDay ? 'За обраний період записів немає.' : 'На обраний день записів немає.'}
                </div>
              )
            }

            const renderEntry = (entry: ListEntry) => {
              if (entry.kind === 'blk') {
                const blk = entry.item
                return (
                  <div key={`list-blk-${blk.id}`} className={styles.listRow}>
                    <div>
                      <strong>
                        🚫 {blk.localStartTime}–{blk.localEndTime}
                      </strong>{' '}
                      · {barberMap.get(blk.barberId) ?? 'Майстер'}
                      {blk.reason ? ` — ${blk.reason}` : ''}
                    </div>
                    {blk.canEdit && (
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnDanger}`}
                        onClick={() => void handleDeleteBlocked(blk.id)}
                      >
                        Видалити
                      </button>
                    )}
                  </div>
                )
              }

              const appt = entry.item
              const colorClass = styles[`color_${appt.color ?? 'default'}`]
              const canQuickComplete =
                appt.canEdit && (appt.status === 'pending' || appt.status === 'confirmed')
              return (
                <div
                  key={`list-appt-${appt.id}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => openApptModal(appt)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      openApptModal(appt)
                    }
                  }}
                  className={`${styles.listRow} ${styles[`status_${appt.status}`]} ${colorClass}`}
                >
                  <div>
                    <strong>
                      {STATUS_ICONS[appt.status]} {appt.localStartTime}–{appt.localEndTime}
                    </strong>{' '}
                    · <strong>{appt.clientName}</strong>
                    {appt.canEdit && appt.clientPhone ? ` (${appt.clientPhone})` : ''}
                    <div className={styles.apptService} style={{ marginTop: '3px' }}>
                      {barberMap.get(appt.barberId) ?? 'Майстер'} · {appt.serviceTitle}
                      {appt.servicePrice !== null ? ` · ${appt.servicePrice} ₴` : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {canQuickComplete && (
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnPrimary}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          void handleQuickComplete(appt.id)
                        }}
                      >
                        ✓ Завершити
                      </button>
                    )}
                    <span className={styles.kpiPill}>{STATUS_LABELS[appt.status]}</span>
                  </div>
                </div>
              )
            }

            if (!isMultiDay) {
              return merged.map(renderEntry)
            }

            const groupedByDate = new Map<string, ListEntry[]>()
            for (const entry of merged) {
              const bucket = groupedByDate.get(entry.localDate)
              if (bucket) bucket.push(entry)
              else groupedByDate.set(entry.localDate, [entry])
            }

            return Array.from(groupedByDate.entries()).map(([dayKey, entries]) => (
              <div key={dayKey} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div className={styles.listDateHeader}>{formatListDateHeading(dayKey)}</div>
                {entries.map(renderEntry)}
              </div>
            ))
          })()}
        </div>
      ) : viewMode === 'week' ? (
        <div className={styles.gridScroll} ref={gridScrollRef}>
          <div className={styles.gridContainer}>
            <div className={styles.headerRow} style={weekColumnsStyle}>
              <div className={styles.timeCorner}>Час</div>
              {weekDays.map((dayStr) => {
                const dow = getDayOfWeekFromDate(dayStr)
                const wh =
                  activeWeekBarber?.schedulesByDate?.[dayStr] ??
                  activeWeekBarber?.workingHours.find((w) => w.dayOfWeek === dow)
                const hoursText =
                  wh?.isWorking && wh.startTime && wh.endTime
                    ? `${wh.startTime}–${wh.endTime}`
                    : getOffDayLabel(wh as { dayType?: string } | undefined)

                const isActiveDay = dayStr === date
                return (
                  <button
                    key={dayStr}
                    type="button"
                    onClick={() => setDate(dayStr)}
                    className={`${styles.barberHeader} ${styles.weekDayHeaderBtn} ${
                      isActiveDay ? styles.weekDayHeaderActive : ''
                    }`}
                  >
                    <div>
                      <div className={styles.barberName}>{formatWeekPill(dayStr)}</div>
                      <div className={styles.barberHours}>{hoursText}</div>
                    </div>
                  </button>
                )
              })}
            </div>

            <div className={styles.bodyGrid} style={weekColumnsStyle}>
              <div className={styles.timeAxis}>
                {timeSlots.map((slot) => (
                  <div
                    key={slot.label}
                    style={{ height: `${slotHeightPx}px` }}
                    className={`${styles.timeTick} ${slot.isHour ? '' : styles.timeTickSub}`}
                  >
                    {slot.isHour || granularity === 15 ? slot.label : ''}
                  </div>
                ))}
              </div>

              {weekDays.map((dayStr) => {
                const dow = getDayOfWeekFromDate(dayStr)
                const wh =
                  activeWeekBarber?.schedulesByDate?.[dayStr] ??
                  activeWeekBarber?.workingHours.find((w) => w.dayOfWeek === dow)
                const workStart =
                  wh?.isWorking && wh.startTime ? timeToMinutes(wh.startTime) : null
                const workEnd = wh?.isWorking && wh.endTime ? timeToMinutes(wh.endTime) : null
                const canEditCol =
                  !isBarberRole || activeWeekBarberId === myBarberId

                const dayAppts = (data?.appointments ?? []).filter(
                  (a) =>
                    a.barberId === activeWeekBarberId &&
                    a.localDate === dayStr &&
                    (showCancelled || a.status !== 'cancelled'),
                )
                const dayBlocked = (data?.blockedSlots ?? []).filter(
                  (b) => b.barberId === activeWeekBarberId && b.localDate === dayStr,
                )

                return (
                  <div
                    key={dayStr}
                    className={`${styles.barberColumn} ${
                      dayStr === date ? styles.weekColumnActive : ''
                    }`}
                  >
                    {timeSlots.map((slot) => {
                      const isOff =
                        workStart === null ||
                        workEnd === null ||
                        slot.minutes < workStart ||
                        slot.minutes >= workEnd

                      return (
                        <div
                          key={slot.label}
                          style={{
                            height: `${slotHeightPx}px`,
                            ...(canEditCol ? {} : { cursor: 'default' }),
                          }}
                          role={canEditCol ? 'button' : undefined}
                          tabIndex={canEditCol ? 0 : undefined}
                          onClick={
                            canEditCol
                              ? () => openCreateModal(activeWeekBarberId, dayStr, slot.label)
                              : undefined
                          }
                          className={`${styles.slotCell} ${
                            slot.isHour ? '' : styles.slotCellSub
                          } ${isOff ? styles.slotCellOff : ''}`}
                        />
                      )
                    })}

                    {dayStr === kyivNow.dateStr && nowOffsetPx !== null && (
                      <div className={styles.nowLine} style={{ top: `${nowOffsetPx}px` }}>
                        <span className={styles.nowDot} />
                      </div>
                    )}

                    {dayBlocked.map(renderBlockedCard)}
                    {dayAppts.map(renderApptCard)}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      ) : (
        <div className={styles.gridScroll} ref={gridScrollRef}>
          <div className={styles.gridContainer}>
            <div className={styles.headerRow} style={dayColumnsStyle}>
              <div className={styles.timeCorner}>Час</div>
              {visibleBarbers.map((barber) => {
                const wh =
                  barber.schedulesByDate?.[date] ??
                  barber.workingHours.find((w) => w.dayOfWeek === data?.dayOfWeek)
                const hoursText =
                  wh?.isWorking && wh.startTime && wh.endTime
                    ? `${wh.startTime}–${wh.endTime}`
                    : getOffDayLabel(wh as { dayType?: string } | undefined)

                return (
                  <div key={barber.id} className={styles.barberHeader}>
                    <div className={styles.avatar}>
                      {barber.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={barber.photoUrl} alt={barber.name} className={styles.avatarImg} />
                      ) : (
                        getInitials(barber.name)
                      )}
                    </div>
                    <div>
                      <div className={styles.barberName}>{barber.name}</div>
                      <div className={styles.barberHours}>{hoursText}</div>
                    </div>
                  </div>
                )
              })}
            </div>

            <div className={styles.bodyGrid} style={dayColumnsStyle}>
              <div className={styles.timeAxis}>
                {timeSlots.map((slot) => (
                  <div
                    key={slot.label}
                    style={{ height: `${slotHeightPx}px` }}
                    className={`${styles.timeTick} ${slot.isHour ? '' : styles.timeTickSub}`}
                  >
                    {slot.isHour || granularity === 15 ? slot.label : ''}
                  </div>
                ))}
              </div>

              {visibleBarbers.map((barber) => {
                const canEditColumn = !isBarberRole || barber.id === myBarberId
                const wh =
                  barber.schedulesByDate?.[date] ??
                  barber.workingHours.find((w) => w.dayOfWeek === data?.dayOfWeek)
                const workStart =
                  wh?.isWorking && wh.startTime ? timeToMinutes(wh.startTime) : null
                const workEnd = wh?.isWorking && wh.endTime ? timeToMinutes(wh.endTime) : null

                const barberAppts = (data?.appointments ?? []).filter(
                  (a) =>
                    a.barberId === barber.id && (showCancelled || a.status !== 'cancelled'),
                )
                const barberBlocked = (data?.blockedSlots ?? []).filter(
                  (b) => b.barberId === barber.id,
                )

                return (
                  <div key={barber.id} className={styles.barberColumn}>
                    {timeSlots.map((slot) => {
                      const isOff =
                        workStart === null ||
                        workEnd === null ||
                        slot.minutes < workStart ||
                        slot.minutes >= workEnd

                      return (
                        <div
                          key={slot.label}
                          role={canEditColumn ? 'button' : undefined}
                          tabIndex={canEditColumn ? 0 : undefined}
                          aria-label={canEditColumn ? `${barber.name}, ${slot.label}` : undefined}
                          onClick={
                            canEditColumn
                              ? () => openCreateModal(barber.id, date, slot.label)
                              : undefined
                          }
                          onKeyDown={
                            canEditColumn
                              ? (e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault()
                                    openCreateModal(barber.id, date, slot.label)
                                  }
                                }
                              : undefined
                          }
                          style={{
                            height: `${slotHeightPx}px`,
                            ...(canEditColumn ? {} : { cursor: 'default' }),
                          }}
                          className={`${styles.slotCell} ${
                            slot.isHour ? '' : styles.slotCellSub
                          } ${isOff ? styles.slotCellOff : ''}`}
                        />
                      )
                    })}

                    {isToday && nowOffsetPx !== null && (
                      <div className={styles.nowLine} style={{ top: `${nowOffsetPx}px` }}>
                        <span className={styles.nowDot} />
                      </div>
                    )}

                    {barberBlocked.map(renderBlockedCard)}
                    {barberAppts.map(renderApptCard)}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* Quick Create Modal */}
      {createModal && (
        <div
          className={styles.modalBackdrop}
          onClick={() => setCreateModal(null)}
          role="dialog"
          aria-modal="true"
        >
          <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <h3 className={styles.modalTitle}>
                {allBarbers.find((b) => b.id === createModal.barberId)?.name} · {createModal.date},{' '}
                {createModal.startTime}
              </h3>
              <button type="button" className={styles.btn} onClick={() => setCreateModal(null)}>
                ×
              </button>
            </div>

            <div className={styles.tabs}>
              <button
                type="button"
                className={`${styles.btn} ${
                  createModal.tab === 'appointment' ? styles.btnPrimary : ''
                }`}
                onClick={() =>
                  setCreateModal((m) => (m ? { ...m, tab: 'appointment' } : null))
                }
              >
                Новий запис
              </button>
              <button
                type="button"
                className={`${styles.btn} ${
                  createModal.tab === 'blocked-slot' ? styles.btnPrimary : ''
                }`}
                onClick={() =>
                  setCreateModal((m) => (m ? { ...m, tab: 'blocked-slot' } : null))
                }
              >
                Блокування часу
              </button>
            </div>

            {modalError && <div className={styles.errorBox}>{modalError}</div>}

            <form onSubmit={handleCreateSubmit}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px', gap: '8px' }}>
                <div className={styles.field}>
                  <label className={styles.label}>Дата</label>
                  <input
                    type="date"
                    className={styles.input}
                    value={createModal.date}
                    onChange={(e) =>
                      e.target.value &&
                      setCreateModal((m) => (m ? { ...m, date: e.target.value } : null))
                    }
                  />
                </div>
                <div className={styles.field}>
                  <label className={styles.label}>Початок</label>
                  <input
                    className={styles.input}
                    value={createModal.startTime}
                    onChange={(e) =>
                      setCreateModal((m) => (m ? { ...m, startTime: e.target.value } : null))
                    }
                  />
                </div>
              </div>

              {createModal.tab === 'appointment' ? (
                <>
                  <div className={styles.field}>
                    <label className={styles.label}>Послуги</label>
                    <div className={styles.serviceChips}>
                      {(data?.services ?? [])
                        .filter((svc) => svc.barberIds.includes(createModal.barberId))
                        .map((svc) => {
                          const active = createServiceIds.includes(svc.id)
                          return (
                            <button
                              key={svc.id}
                              type="button"
                              onClick={() =>
                                setCreateServiceIds((prev) =>
                                  prev.includes(svc.id)
                                    ? prev.filter((id) => id !== svc.id)
                                    : [...prev, svc.id],
                                )
                              }
                              className={`${styles.serviceChip} ${
                                active ? styles.serviceChipActive : ''
                              }`}
                            >
                              {svc.title} ({svc.durationMinutes} хв)
                            </button>
                          )
                        })}
                    </div>
                    {(() => {
                      const chosen = (data?.services ?? []).filter((s) =>
                        createServiceIds.includes(s.id),
                      )
                      const modalBarber = allBarbers.find((b) => b.id === createModal.barberId)
                      const totals = resolveServicesTotals(
                        chosen.map((s) => ({
                          durationMinutes: s.durationMinutes,
                          price: s.price,
                          gradeOverrides: (s.gradeOverrides ?? []).map((o) => ({
                            grade: o.gradeId,
                            price: o.price,
                            durationMinutes: o.durationMinutes ?? null,
                          })),
                          barberOverrides: s.barberOverrides.map((o) => ({
                            barber: o.barberId,
                            price: o.price,
                            durationMinutes: o.durationMinutes ?? null,
                          })),
                        })),
                        modalBarber
                          ? {
                              id: modalBarber.id,
                              grade: modalBarber.grade ?? modalBarber.gradeId ?? null,
                            }
                          : null,
                      )
                      return (
                        <div style={{ marginTop: '6px', fontSize: '12px', color: '#C8A26A', fontWeight: 600 }}>
                          Разом: {totals.totalDuration} хв · {totals.totalPrice} ₴
                        </div>
                      )
                    })()}
                  </div>
                  <div ref={clientAutocompleteRef}>
                    <div className={`${styles.field} ${styles.autocompleteWrap}`}>
                      <label className={styles.label}>Ім&apos;я клієнта *</label>
                      <input
                        className={styles.input}
                        required
                        value={createName}
                        onFocus={() => setActiveClientField('name')}
                        onChange={(e) => {
                          const val = e.target.value
                          setCreateName(val)
                          setSelectedCrmClient(null)
                          setActiveClientField('name')
                          if (val.trim().length < 2) setClientResults([])
                        }}
                        placeholder="Олександр"
                      />
                      {activeClientField === 'name' &&
                        !selectedCrmClient &&
                        clientResults.length > 0 && (
                          <div className={styles.clientDropdown}>
                            {clientResults.map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                className={styles.clientOption}
                                onClick={() => {
                                  setSelectedCrmClient(c)
                                  setCreateName(c.name)
                                  setCreatePhone(c.phone)
                                  setActiveClientField(null)
                                  setClientResults([])
                                }}
                              >
                                <span>
                                  <strong>{c.name}</strong> · {c.phone}
                                </span>
                                <span style={{ opacity: 0.75 }}>
                                  Візитів: {c.visitsCount}
                                  {c.noShowCount > 0 ? ` · ⚠️ ${c.noShowCount}` : ''}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                    </div>
                    <div className={`${styles.field} ${styles.autocompleteWrap}`}>
                      <label className={styles.label}>Телефон *</label>
                      <input
                        className={styles.input}
                        required
                        value={createPhone}
                        onFocus={() => setActiveClientField('phone')}
                        onChange={(e) => {
                          const val = e.target.value
                          setCreatePhone(val)
                          setSelectedCrmClient(null)
                          setActiveClientField('phone')
                          if (val.replace(/\D/g, '').length < 3 && val.trim().length < 3) {
                            setClientResults([])
                          }
                        }}
                        placeholder="+380 67 123 45 67"
                      />
                      {activeClientField === 'phone' &&
                        !selectedCrmClient &&
                        clientResults.length > 0 && (
                          <div className={styles.clientDropdown}>
                            {clientResults.map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                className={styles.clientOption}
                                onClick={() => {
                                  setSelectedCrmClient(c)
                                  setCreateName(c.name)
                                  setCreatePhone(c.phone)
                                  setActiveClientField(null)
                                  setClientResults([])
                                }}
                              >
                                <span>
                                  <strong>{c.name}</strong> · {c.phone}
                                </span>
                                <span style={{ opacity: 0.75 }}>
                                  Візитів: {c.visitsCount}
                                  {c.noShowCount > 0 ? ` · ⚠️ ${c.noShowCount}` : ''}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      {selectedCrmClient && (
                        <div
                          style={{
                            marginTop: '6px',
                            fontSize: '12px',
                            display: 'flex',
                            flexWrap: 'wrap',
                            gap: '6px',
                            alignItems: 'center',
                          }}
                        >
                          <span className={styles.kpiPill}>
                            Візитів: {selectedCrmClient.visitsCount}
                          </span>
                          {selectedCrmClient.noShowCount > 0 && (
                            <span className={styles.warnBadge}>
                              ⚠️ Неявок: {selectedCrmClient.noShowCount}
                            </span>
                          )}
                          {selectedCrmClient.notes && (
                            <span style={{ opacity: 0.85 }}>📝 {selectedCrmClient.notes}</span>
                          )}
                          <button
                            type="button"
                            aria-label="Відвʼязати клієнта"
                            title="Очистити вибір клієнта"
                            onClick={() => setSelectedCrmClient(null)}
                            style={{
                              border: 'none',
                              background: 'transparent',
                              color: 'var(--theme-elevation-500)',
                              cursor: 'pointer',
                              fontSize: '14px',
                              lineHeight: 1,
                              padding: '2px 4px',
                            }}
                          >
                            ×
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label}>Нотатка до візиту</label>
                    <textarea
                      className={styles.textarea}
                      rows={2}
                      value={createNotes}
                      onChange={(e) => setCreateNotes(e.target.value)}
                    />
                  </div>
                  <div className={styles.field}>
                    <span className={styles.label}>Колір запису</span>
                    <div className={styles.swatches}>
                      {COLOR_SWATCHES.map((sw) => (
                        <button
                          key={sw.key}
                          type="button"
                          title={sw.label}
                          aria-label={sw.label}
                          onClick={() => setCreateColor(sw.key)}
                          className={`${styles.swatchBtn} ${
                            createColor === sw.key ? styles.swatchBtnActive : ''
                          }`}
                          style={{ backgroundColor: sw.hex }}
                        />
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className={styles.field}>
                    <label className={styles.label}>Час завершення (ГГ:ХХ)</label>
                    <input
                      className={styles.input}
                      required
                      value={blockEndTime}
                      onChange={(e) => setBlockEndTime(e.target.value)}
                      placeholder="14:00"
                    />
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label}>Причина</label>
                    <input
                      className={styles.input}
                      value={blockReason}
                      onChange={(e) => setBlockReason(e.target.value)}
                      placeholder="Перерва, обід…"
                    />
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={saving}
                className={`${styles.btn} ${styles.btnPrimary}`}
                style={{ width: '100%' }}
              >
                {saving ? 'Збереження…' : 'Зберегти'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Visit Details Modal */}
      {selectedAppt && (
        <div
          className={styles.modalBackdrop}
          onClick={() => setSelectedAppt(null)}
          role="dialog"
          aria-modal="true"
        >
          <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <h3 className={styles.modalTitle}>
                Візит #{selectedAppt.id} · {selectedAppt.localStartTime}–{selectedAppt.localEndTime}
              </h3>
              <button type="button" className={styles.btn} onClick={() => setSelectedAppt(null)}>
                ×
              </button>
            </div>

            {selectedAppt.canEdit && (
              <>
                {(selectedAppt.status === 'pending' || selectedAppt.status === 'confirmed') && (
                  <button
                    type="button"
                    disabled={saving}
                    className={`${styles.btn} ${styles.btnPrimary}`}
                    style={{ width: '100%', marginBottom: '10px', padding: '9px 14px' }}
                    onClick={() => void handlePatchAppointment({ status: 'completed' })}
                  >
                    ✓ Завершити візит
                  </button>
                )}
                <div className={styles.segmented} style={{ width: '100%', marginBottom: '14px' }}>
                  {(
                    [
                      { key: 'pending', label: 'Очікує' },
                      { key: 'confirmed', label: 'Підтверджено' },
                      { key: 'completed', label: 'Завершено' },
                      { key: 'no_show', label: "Не з'явився" },
                      { key: 'cancelled', label: 'Скасовано' },
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.key}
                      type="button"
                      disabled={saving}
                      style={{ flex: 1 }}
                      className={`${styles.segBtn} ${
                        selectedAppt.status === st.key ? styles.segBtnActive : ''
                      }`}
                      onClick={() => void handlePatchAppointment({ status: st.key })}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
              <p style={{ margin: 0, fontSize: '15px', fontWeight: 700 }}>
                {selectedAppt.clientName}
              </p>
              {selectedAppt.isNewClient && <span className={styles.newBadge}>NEW</span>}
              {selectedAppt.clientNoShowCount > 0 && (
                <span className={styles.warnBadge}>
                  ⚠️ Неявок: {selectedAppt.clientNoShowCount}
                </span>
              )}
              {selectedAppt.clientVisitsCount > 0 && (
                <span style={{ fontSize: '12px', opacity: 0.75 }}>
                  Візитів: {selectedAppt.clientVisitsCount}
                </span>
              )}
            </div>
            {selectedAppt.canEdit && selectedAppt.clientPhone && (
              <p style={{ margin: '0 0 6px', fontSize: '13px' }}>
                📞{' '}
                <a
                  href={`tel:${selectedAppt.clientPhone.replace(/[^\d+]/g, '')}`}
                  style={{ color: '#C8A26A' }}
                >
                  {selectedAppt.clientPhone}
                </a>
                {selectedAppt.clientTelegram ? ` · ${selectedAppt.clientTelegram}` : ''}
              </p>
            )}
            <p style={{ margin: '0 0 12px', fontSize: '13px', opacity: 0.85 }}>
              ✂️ {selectedAppt.serviceTitle} ({selectedAppt.serviceDuration} хв ·{' '}
              {selectedAppt.servicePrice ?? 0} ₴) · <b>{STATUS_LABELS[selectedAppt.status]}</b>
            </p>

            {clientOrders.length > 0 && (
              <div
                style={{
                  marginBottom: '12px',
                  padding: '10px 12px',
                  borderRadius: '6px',
                  border: '1px solid rgba(200, 162, 106, 0.35)',
                  background: 'rgba(200, 162, 106, 0.08)',
                }}
              >
                <div
                  style={{
                    fontSize: '12px',
                    fontWeight: 700,
                    color: 'var(--baloo-gold-text, #E6C994)',
                    marginBottom: '6px',
                  }}
                >
                  🛍 Замовлення косметики
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {clientOrders.map((ord) => {
                    const summary = ord.items
                      .map((i) => (i.quantity > 1 ? `${i.productTitle} ×${i.quantity}` : i.productTitle))
                      .join(', ')
                    const busy = completingOrderId === ord.id
                    return (
                      <div
                        key={ord.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          fontSize: '12.5px',
                        }}
                      >
                        <span style={{ minWidth: 0 }}>
                          <b>{ord.orderNumber}</b> · {summary} ({ord.totalAmount} ₴)
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          className={`${styles.btn} ${styles.btnPrimary}`}
                          style={{ flexShrink: 0, padding: '4px 10px', fontSize: '12px' }}
                          onClick={async () => {
                            setCompletingOrderId(ord.id)
                            setModalError(null)
                            try {
                              const res = await fetch(`/api/admin/orders/${ord.id}`, {
                                method: 'PATCH',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ status: 'completed' }),
                              })
                              if (!res.ok) {
                                const err = (await res.json().catch(() => ({}))) as { error?: string }
                                setModalError(err.error || 'Не вдалося оновити замовлення.')
                                return
                              }
                              setClientOrders((prev) => prev.filter((o) => o.id !== ord.id))
                            } finally {
                              setCompletingOrderId(null)
                            }
                          }}
                        >
                          {busy ? 'Оновлення…' : '✓ Видати'}
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {modalError && <div className={styles.errorBox}>{modalError}</div>}

            {selectedAppt.canEdit && (
              <>
                <div className={styles.field}>
                  <span className={styles.label}>Колір запису</span>
                  <div className={styles.swatches}>
                    {COLOR_SWATCHES.map((sw) => (
                      <button
                        key={sw.key}
                        type="button"
                        disabled={saving}
                        title={sw.label}
                        aria-label={sw.label}
                        onClick={() => void handlePatchAppointment({ color: sw.key }, false)}
                        className={`${styles.swatchBtn} ${
                          (selectedAppt.color ?? 'default') === sw.key ? styles.swatchBtnActive : ''
                        }`}
                        style={{ backgroundColor: sw.hex }}
                      />
                    ))}
                  </div>
                </div>

                <div className={styles.field}>
                  <label className={styles.label}>Нотатка до візиту</label>
                  <textarea
                    className={styles.textarea}
                    rows={2}
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                  />
                  <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
                    <button
                      type="button"
                      disabled={saving}
                      className={styles.btn}
                      onClick={() => void handlePatchAppointment({ notes: editNotes }, false)}
                    >
                      Зберегти нотатку
                    </button>
                    <button type="button" className={styles.btn} onClick={handleDuplicateAppt}>
                      ⧉ Дублювати запис (+7 дн)
                    </button>
                  </div>
                </div>

                {selectedAppt.clientId && (
                  <div className={styles.field}>
                    <label className={styles.label}>Нотатки про клієнта</label>
                    <textarea
                      className={styles.textarea}
                      rows={2}
                      value={editClientNotes}
                      onChange={(e) => setEditClientNotes(e.target.value)}
                      placeholder="Улюблена стрижка, побажання..."
                    />
                    <button
                      type="button"
                      disabled={saving}
                      className={styles.btn}
                      style={{ marginTop: '6px' }}
                      onClick={async () => {
                        setSaving(true)
                        try {
                          await fetch('/api/admin/clients', {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              clientId: selectedAppt.clientId,
                              notes: editClientNotes,
                            }),
                          })
                          reloadSchedule()
                        } finally {
                          setSaving(false)
                        }
                      }}
                    >
                      Зберегти профіль клієнта
                    </button>
                  </div>
                )}

                <div
                  style={{
                    borderTop: '1px solid var(--theme-elevation-150)',
                    paddingTop: '12px',
                    marginTop: '12px',
                  }}
                >
                  <p className={styles.label}>Перенести візит</p>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: isBarberRole ? '120px auto' : '1fr 100px auto',
                      gap: '8px',
                    }}
                  >
                    {!isBarberRole && (
                      <select
                        className={styles.select}
                        value={rescheduleBarberId}
                        onChange={(e) => setRescheduleBarberId(Number(e.target.value))}
                      >
                        {allBarbers.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <input
                      className={styles.input}
                      value={rescheduleTime}
                      onChange={(e) => setRescheduleTime(e.target.value)}
                      placeholder="14:00"
                    />
                    <button
                      type="button"
                      disabled={saving}
                      className={styles.btn}
                      onClick={() =>
                        void handlePatchAppointment({
                          ...(isBarberRole ? {} : { barberId: rescheduleBarberId }),
                          date: selectedAppt.localDate || date,
                          startTime: rescheduleTime,
                        })
                      }
                    >
                      Перенести
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
