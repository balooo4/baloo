'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'

import { timeToMinutes } from '@/utilities/time'

import styles from './ScheduleJournal.module.css'

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('')
}

const GRID_START_HOUR = 9
const GRID_END_HOUR = 21
const SLOT_MINUTES = 30
const SLOT_HEIGHT_PX = 54
const GRID_START_MINUTES = GRID_START_HOUR * 60
const GRID_END_MINUTES = GRID_END_HOUR * 60
const TOTAL_SLOTS = (GRID_END_MINUTES - GRID_START_MINUTES) / SLOT_MINUTES

type WorkingHour = {
  dayOfWeek?: number | null
  isWorking?: boolean | null
  startTime?: string | null
  endTime?: string | null
}

type ScheduleBarber = {
  id: number
  name: string
  grade?: string
  photoUrl: string | null
  workingHours: WorkingHour[]
}

type ScheduleService = {
  id: number
  title: string
  durationMinutes: number
  price: number
  barberIds: number[]
}

type AppointmentStatus = 'pending' | 'confirmed' | 'completed' | 'no_show' | 'cancelled'

type ScheduleAppointment = {
  id: number
  barberId: number
  serviceId: number
  serviceTitle: string
  servicePrice: number | null
  serviceDuration: number
  startTime: string
  endTime: string
  localStartTime: string
  localEndTime: string
  clientName: string
  clientPhone: string
  clientTelegram: string | null
  notes: string | null
  status: AppointmentStatus
  canEdit: boolean
}

type ScheduleBlockedSlot = {
  id: number
  barberId: number
  startTime: string
  endTime: string
  localStartTime: string
  localEndTime: string
  reason: string | null
  canEdit: boolean
}

type ScheduleData = {
  date: string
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

const STATUS_LABELS: Record<AppointmentStatus, string> = {
  pending: 'Очікує',
  confirmed: 'Підтверджено',
  completed: 'Прийшов',
  no_show: "Не з'явився",
  cancelled: 'Скасовано',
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

const TIME_SLOTS = Array.from({ length: TOTAL_SLOTS }, (_, i) => {
  const mins = GRID_START_MINUTES + i * SLOT_MINUTES
  return {
    minutes: mins,
    label: formatTimeFromMinutes(mins),
    isHalfHour: mins % 60 !== 0,
  }
})

export function ScheduleJournal({ initialDate }: { initialDate: string }) {
  const [date, setDate] = useState(initialDate)
  const [showCancelled, setShowCancelled] = useState(false)
  const [onlyMySchedule, setOnlyMySchedule] = useState(false)
  const [refreshTick, setRefreshTick] = useState(0)
  const [scheduleState, setScheduleState] = useState<{
    key: string | null
    data: ScheduleData | null
    error: string | null
  }>({ key: null, data: null, error: null })

  // Quick-create modal state
  const [createModal, setCreateModal] = useState<{
    barberId: number
    startTime: string
    tab: 'appointment' | 'blocked-slot'
  } | null>(null)
  const [createServiceId, setCreateServiceId] = useState<number>(0)
  const [createName, setCreateName] = useState('')
  const [createPhone, setCreatePhone] = useState('')
  const [createNotes, setCreateNotes] = useState('')
  const [blockEndTime, setBlockEndTime] = useState('14:00')
  const [blockReason, setBlockReason] = useState('Перерва')
  const [modalError, setModalError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Visit details modal state
  const [selectedAppt, setSelectedAppt] = useState<ScheduleAppointment | null>(null)
  const [editNotes, setEditNotes] = useState('')
  const [rescheduleBarberId, setRescheduleBarberId] = useState<number>(0)
  const [rescheduleTime, setRescheduleTime] = useState('10:00')

  const requestKey = `${date}:${refreshTick}`

  useEffect(() => {
    const controller = new AbortController()
    fetch(`/api/admin/schedule?date=${encodeURIComponent(date)}`, {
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
  }, [date, requestKey])

  const data = scheduleState.data
  const loading = scheduleState.key !== requestKey
  const loadError = scheduleState.error

  const reloadSchedule = useCallback(() => {
    setRefreshTick((t) => t + 1)
  }, [])

  const kyivNow = getKyivNow()
  const isToday = date === kyivNow.dateStr
  const nowOffsetPx =
    isToday && kyivNow.minutes >= GRID_START_MINUTES && kyivNow.minutes <= GRID_END_MINUTES
      ? ((kyivNow.minutes - GRID_START_MINUTES) / SLOT_MINUTES) * SLOT_HEIGHT_PX
      : null

  const formattedHeaderDate = useMemo(() => {
    const [y, m, d] = date.split('-').map(Number)
    return new Intl.DateTimeFormat('uk-UA', {
      timeZone: 'Europe/Kyiv',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }).format(new Date(Date.UTC(y, m - 1, d, 12, 0, 0)))
  }, [date])

  const openCreateModal = (barberId: number, startTime: string) => {
    const firstSvc =
      data?.services.find((s) => s.barberIds.includes(barberId)) ?? data?.services[0]
    setCreateServiceId(firstSvc?.id ?? 0)
    setCreateName('')
    setCreatePhone('')
    setCreateNotes('')
    const endMins = Math.min(timeToMinutes(startTime) + 60, GRID_END_MINUTES)
    setBlockEndTime(formatTimeFromMinutes(endMins))
    setBlockReason('Перерва')
    setModalError(null)
    setCreateModal({ barberId, startTime, tab: 'appointment' })
  }

  const openApptModal = (appt: ScheduleAppointment) => {
    setSelectedAppt(appt)
    setEditNotes(appt.notes ?? '')
    setRescheduleBarberId(appt.barberId)
    setRescheduleTime(appt.localStartTime)
    setModalError(null)
  }

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!createModal) return
    setSaving(true)
    setModalError(null)

    try {
      const payload =
        createModal.tab === 'appointment'
          ? {
              kind: 'appointment',
              barberId: createModal.barberId,
              serviceId: createServiceId,
              date,
              startTime: createModal.startTime,
              clientName: createName,
              clientPhone: createPhone,
              notes: createNotes,
              status: 'confirmed',
            }
          : {
              kind: 'blocked-slot',
              barberId: createModal.barberId,
              date,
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
  const allBarbers = data?.barbers ?? []
  const barbers =
    isBarberRole && onlyMySchedule && myBarberId
      ? allBarbers.filter((b) => b.id === myBarberId)
      : allBarbers
  const gridColumnsStyle = {
    gridTemplateColumns: `68px repeat(${Math.max(barbers.length, 1)}, minmax(180px, 1fr))`,
  }

  return (
    <div className={styles.wrapper}>
      <div className={styles.topBar}>
        <div className={styles.dateControls}>
          <button
            type="button"
            className={`${styles.btn} ${isToday ? styles.btnPrimary : ''}`}
            onClick={() => setDate(kyivNow.dateStr)}
          >
            Сьогодні
          </button>
          <button
            type="button"
            className={styles.btn}
            aria-label="Попередній день"
            onClick={() => setDate((d) => shiftDate(d, -1))}
          >
            ←
          </button>
          <input
            type="date"
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className={styles.dateInput}
            aria-label="Обрати дату"
          />
          <button
            type="button"
            className={styles.btn}
            aria-label="Наступний день"
            onClick={() => setDate((d) => shiftDate(d, 1))}
          >
            →
          </button>
          <span className={styles.dateLabel}>{formattedHeaderDate}</span>
        </div>

        <div className={styles.controlsRight}>
          {isBarberRole && (
            <div style={{ display: 'inline-flex', gap: '4px' }}>
              <button
                type="button"
                className={`${styles.btn} ${!onlyMySchedule ? styles.btnPrimary : ''}`}
                onClick={() => setOnlyMySchedule(false)}
              >
                Весь зал
              </button>
              <button
                type="button"
                className={`${styles.btn} ${onlyMySchedule ? styles.btnPrimary : ''}`}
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
            Показувати скасовані
          </label>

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

      {loadError && <div className={styles.errorBox}>{loadError}</div>}

      {loading && !data ? (
        <div className={styles.emptyState}>Завантаження журналу…</div>
      ) : barbers.length === 0 ? (
        <div className={styles.emptyState}>
          Немає активних барберів. Додайте майстрів у розділі «Барбери».
        </div>
      ) : (
        <div className={styles.gridScroll}>
          <div className={styles.gridContainer}>
            <div className={styles.headerRow} style={gridColumnsStyle}>
              <div className={styles.timeCorner}>Час</div>
              {barbers.map((barber) => {
                const wh = barber.workingHours.find((w) => w.dayOfWeek === data?.dayOfWeek)
                const hoursText =
                  wh?.isWorking && wh.startTime && wh.endTime
                    ? `${wh.startTime}–${wh.endTime}`
                    : 'Вихідний'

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

            <div className={styles.bodyGrid} style={gridColumnsStyle}>
              <div className={styles.timeAxis}>
                {TIME_SLOTS.map((slot) => (
                  <div
                    key={slot.label}
                    className={`${styles.timeTick} ${slot.isHalfHour ? styles.timeTickHalf : ''}`}
                  >
                    {slot.isHalfHour ? '' : slot.label}
                  </div>
                ))}
              </div>

              {barbers.map((barber) => {
                const canEditColumn = !isBarberRole || barber.id === myBarberId
                const wh = barber.workingHours.find((w) => w.dayOfWeek === data?.dayOfWeek)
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
                    {TIME_SLOTS.map((slot) => {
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
                            canEditColumn ? () => openCreateModal(barber.id, slot.label) : undefined
                          }
                          onKeyDown={
                            canEditColumn
                              ? (e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault()
                                    openCreateModal(barber.id, slot.label)
                                  }
                                }
                              : undefined
                          }
                          style={canEditColumn ? undefined : { cursor: 'default' }}
                          className={`${styles.slotCell} ${
                            slot.isHalfHour ? styles.slotCellHalf : ''
                          } ${isOff ? styles.slotCellOff : ''}`}
                        />
                      )
                    })}

                    {nowOffsetPx !== null && (
                      <div className={styles.nowLine} style={{ top: `${nowOffsetPx}px` }}>
                        <span className={styles.nowDot} />
                      </div>
                    )}

                    {barberBlocked.map((blk) => {
                      const sMins = Math.max(timeToMinutes(blk.localStartTime), GRID_START_MINUTES)
                      const eMins = Math.min(timeToMinutes(blk.localEndTime), GRID_END_MINUTES)
                      if (eMins <= sMins) return null
                      const top = ((sMins - GRID_START_MINUTES) / SLOT_MINUTES) * SLOT_HEIGHT_PX
                      const height = Math.max(
                        ((eMins - sMins) / SLOT_MINUTES) * SLOT_HEIGHT_PX - 2,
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
                    })}

                    {barberAppts.map((appt) => {
                      const sMins = Math.max(timeToMinutes(appt.localStartTime), GRID_START_MINUTES)
                      const eMins = Math.min(timeToMinutes(appt.localEndTime), GRID_END_MINUTES)
                      const durationMinutes = Math.max(eMins - sMins, appt.serviceDuration)
                      const isCompact = durationMinutes <= 45
                      const top = ((sMins - GRID_START_MINUTES) / SLOT_MINUTES) * SLOT_HEIGHT_PX
                      const height = Math.max(
                        ((Math.max(eMins, sMins + 30) - sMins) / SLOT_MINUTES) * SLOT_HEIGHT_PX - 2,
                        48,
                      )
                      const cardTitle = appt.canEdit
                        ? `${appt.localStartTime}–${appt.localEndTime} · ${appt.clientName} · ${appt.serviceTitle} · ${STATUS_LABELS[appt.status]}`
                        : `${appt.localStartTime}–${appt.localEndTime} · Зайнято`

                      if (!appt.canEdit) {
                        return (
                          <div
                            key={`appt-${appt.id}`}
                            title={cardTitle}
                            className={`${styles.apptCard} ${styles.status_cancelled}`}
                            style={{ top: `${top + 1}px`, height: `${height}px`, cursor: 'default' }}
                          >
                            <div className={styles.apptCompactLine1}>
                              {appt.localStartTime}–{appt.localEndTime} · <strong>Зайнято</strong>
                            </div>
                          </div>
                        )
                      }

                      return (
                        <button
                          key={`appt-${appt.id}`}
                          type="button"
                          title={cardTitle}
                          onClick={(e) => {
                            e.stopPropagation()
                            openApptModal(appt)
                          }}
                          className={`${styles.apptCard} ${
                            isCompact ? '' : styles.apptCardStandard
                          } ${styles[`status_${appt.status}`]}`}
                          style={{ top: `${top + 1}px`, height: `${height}px` }}
                        >
                          {isCompact ? (
                            <>
                              <div className={styles.apptCompactLine1}>
                                {appt.localStartTime}–{appt.localEndTime} ·{' '}
                                <strong>{appt.clientName}</strong>
                              </div>
                              <div className={styles.apptService}>
                                {appt.serviceTitle}
                                {appt.servicePrice !== null ? ` · ${appt.servicePrice} ₴` : ''}
                              </div>
                            </>
                          ) : (
                            <>
                              <div className={styles.apptHeader}>
                                <span>
                                  {appt.localStartTime}–{appt.localEndTime}
                                </span>
                                <span className={styles.badge}>{STATUS_LABELS[appt.status]}</span>
                              </div>
                              <div className={styles.apptClient}>{appt.clientName}</div>
                              <div className={styles.apptService}>
                                {appt.serviceTitle}
                                {appt.servicePrice !== null ? ` · ${appt.servicePrice} ₴` : ''}
                              </div>
                              {appt.notes && <div className={styles.apptNotes}>{appt.notes}</div>}
                            </>
                          )}
                        </button>
                      )
                    })}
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
                {barbers.find((b) => b.id === createModal.barberId)?.name} · {date},{' '}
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
              {createModal.tab === 'appointment' ? (
                <>
                  <div className={styles.field}>
                    <label className={styles.label}>Послуга</label>
                    <select
                      className={styles.select}
                      value={createServiceId}
                      onChange={(e) => setCreateServiceId(Number(e.target.value))}
                    >
                      {(data?.services ?? []).map((svc) => (
                        <option key={svc.id} value={svc.id}>
                          {svc.title} ({svc.durationMinutes} хв · {svc.price} ₴)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label}>Ім&apos;я клієнта *</label>
                    <input
                      className={styles.input}
                      required
                      value={createName}
                      onChange={(e) => setCreateName(e.target.value)}
                      placeholder="Олександр"
                    />
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label}>Телефон *</label>
                    <input
                      className={styles.input}
                      required
                      value={createPhone}
                      onChange={(e) => setCreatePhone(e.target.value)}
                      placeholder="+380 67 123 45 67"
                    />
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label}>Нотатка</label>
                    <textarea
                      className={styles.textarea}
                      rows={2}
                      value={createNotes}
                      onChange={(e) => setCreateNotes(e.target.value)}
                    />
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

            <p style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 700 }}>
              {selectedAppt.clientName}
            </p>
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
            <p style={{ margin: '0 0 12px', fontSize: '13px', opacity: 0.85 }}>
              ✂️ {selectedAppt.serviceTitle} ({selectedAppt.serviceDuration} хв ·{' '}
              {selectedAppt.servicePrice} ₴) · <b>{STATUS_LABELS[selectedAppt.status]}</b>
            </p>

            {modalError && <div className={styles.errorBox}>{modalError}</div>}

            <div className={styles.statusActions}>
              {selectedAppt.status === 'pending' && (
                <>
                  <button
                    type="button"
                    disabled={saving}
                    className={`${styles.btn} ${styles.btnPrimary}`}
                    onClick={() => void handlePatchAppointment({ status: 'confirmed' })}
                  >
                    ✅ Підтвердити
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    className={`${styles.btn} ${styles.btnDanger}`}
                    onClick={() => void handlePatchAppointment({ status: 'cancelled' })}
                  >
                    ❌ Скасувати
                  </button>
                </>
              )}
              {selectedAppt.status === 'confirmed' && (
                <>
                  <button
                    type="button"
                    disabled={saving}
                    className={styles.btn}
                    onClick={() => void handlePatchAppointment({ status: 'no_show' })}
                  >
                    🚫 Не з&apos;явився
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    className={`${styles.btn} ${styles.btnDanger}`}
                    onClick={() => void handlePatchAppointment({ status: 'cancelled' })}
                  >
                    ❌ Скасувати
                  </button>
                </>
              )}
              {(selectedAppt.status === 'cancelled' ||
                selectedAppt.status === 'no_show' ||
                selectedAppt.status === 'completed') && (
                <button
                  type="button"
                  disabled={saving}
                  className={`${styles.btn} ${styles.btnPrimary}`}
                  style={{ gridColumn: '1 / -1' }}
                  onClick={() => void handlePatchAppointment({ status: 'confirmed' })}
                >
                  ↺ Відновити
                </button>
              )}
            </div>

            <div className={styles.field}>
              <label className={styles.label}>Нотатка</label>
              <textarea
                className={styles.textarea}
                rows={2}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
              />
              <button
                type="button"
                disabled={saving}
                className={styles.btn}
                style={{ marginTop: '6px' }}
                onClick={() => void handlePatchAppointment({ notes: editNotes }, false)}
              >
                Зберегти нотатку
              </button>
            </div>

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
                      date,
                      startTime: rescheduleTime,
                    })
                  }
                >
                  Перенести
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
