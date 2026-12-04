'use client'

import { useStepNav } from '@payloadcms/ui'
import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'

import type {
  BarberPeriodSummary,
  BulkSchedulePattern,
  EffectiveWorkHours,
  WorkDayType,
} from '@/lib/work-schedule'

import styles from './WorkScheduleMatrix.module.css'

type MatrixBarber = {
  id: number
  name: string
  grade: string
  photoUrl: string | null
  summary?: BarberPeriodSummary
}

type MatrixCell = EffectiveWorkHours & {
  activeAppointments: number
}

type MatrixResponse = {
  startDate: string
  endDate: string
  dates: string[]
  actor: {
    role: 'admin' | 'barber'
    barberProfileId: number | null
  }
  barbers: MatrixBarber[]
  cells: Record<string, MatrixCell>
}

const WEEKDAY_SHORT_UK = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']

const TIME_OPTIONS: string[] = []
for (let mins = 8 * 60; mins <= 22 * 60; mins += 30) {
  const hh = String(Math.floor(mins / 60)).padStart(2, '0')
  const mm = String(mins % 60).padStart(2, '0')
  TIME_OPTIONS.push(`${hh}:${mm}`)
}

function shiftDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0)).toISOString().slice(0, 10)
}

function shiftMonth(monthStr: string, deltaMonths: number): string {
  const [y, m] = monthStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 15, 12, 0, 0))
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`
}

function getMonthRange(monthStr: string): { startDate: string; endDate: string } {
  const [y, m] = monthStr.split('-').map(Number)
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return {
    startDate: `${monthStr}-01`,
    endDate: `${monthStr}-${String(days).padStart(2, '0')}`,
  }
}

function getDow(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('')
}

function compactHours(cell: MatrixCell): string {
  if (!cell.isWorking || !cell.startTime || !cell.endTime) {
    if (cell.dayType === 'sick_leave') return 'Лік.'
    if (cell.dayType === 'vacation') return 'Відп.'
    return 'Вих.'
  }
  const s = cell.startTime.endsWith(':00') ? cell.startTime.slice(0, 2) : cell.startTime
  const e = cell.endTime.endsWith(':00') ? cell.endTime.slice(0, 2) : cell.endTime
  return `${s}–${e}`
}

function getCellClassByDayType(cell: MatrixCell): string {
  if (cell.isWorking) return ''
  if (cell.dayType === 'sick_leave') return styles.cellBtnSick
  if (cell.dayType === 'vacation') return styles.cellBtnVacation
  return styles.cellBtnOff
}

function getDayTypeTitle(cell: MatrixCell): string {
  if (cell.isWorking) return `${cell.startTime}–${cell.endTime}`
  if (cell.dayType === 'sick_leave') return 'Лікарняний'
  if (cell.dayType === 'vacation') return 'Відпустка'
  return 'Вихідний'
}

export function WorkScheduleMatrix({ initialDate }: { initialDate: string }) {
  const { setStepNav } = useStepNav()

  useEffect(() => {
    setStepNav([{ label: 'Графік роботи' }])
  }, [setStepNav])

  const [viewMode, setViewMode] = useState<'month' | '2weeks'>('month')
  const [anchorDate, setAnchorDate] = useState(initialDate)
  const [data, setData] = useState<MatrixResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)

  // Single-cell modal state
  const [editingCell, setEditingCell] = useState<{
    barber: MatrixBarber
    date: string
    cell: MatrixCell
  } | null>(null)
  const [cellDayType, setCellDayType] = useState<WorkDayType>('working')
  const [cellStart, setCellStart] = useState('10:00')
  const [cellEnd, setCellEnd] = useState('20:00')
  const [cellNote, setCellNote] = useState('')
  const [cellSaving, setCellSaving] = useState(false)
  const [cellError, setCellError] = useState<string | null>(null)
  const [cellConflict, setCellConflict] = useState<string | null>(null)

  // Bulk-fill modal state
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulkBarberId, setBulkBarberId] = useState<number>(0)
  const [bulkStartDate, setBulkStartDate] = useState(initialDate)
  const [bulkEndDate, setBulkEndDate] = useState(shiftDate(initialDate, 13))
  const [bulkPattern, setBulkPattern] = useState<BulkSchedulePattern>('weekdays')
  const [bulkStartTime, setBulkStartTime] = useState('10:00')
  const [bulkEndTime, setBulkEndTime] = useState('20:00')
  const [bulkNote, setBulkNote] = useState('')
  const [bulkSaving, setBulkSaving] = useState(false)
  const [bulkError, setBulkError] = useState<string | null>(null)
  const [bulkConflict, setBulkConflict] = useState<string | null>(null)

  const range = useMemo(() => {
    if (viewMode === 'month') {
      return getMonthRange(anchorDate.slice(0, 7))
    }
    return {
      startDate: anchorDate,
      endDate: shiftDate(anchorDate, 13),
    }
  }, [viewMode, anchorDate])

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({
      startDate: range.startDate,
      endDate: range.endDate,
    })

    fetch(`/api/admin/work-schedule?${params.toString()}`, {
      credentials: 'include',
      signal: controller.signal,
    })
      .then(async (res) => {
        const json = (await res.json()) as MatrixResponse & { error?: string }
        if (!res.ok) {
          throw new Error(json.error || 'Не вдалося завантажити графік роботи.')
        }
        setData(json)
        setError(null)
        setLoading(false)
      })
      .catch((err) => {
        if ((err as Error).name === 'AbortError') return
        setError((err as Error).message)
        setLoading(false)
      })

    return () => controller.abort()
  }, [range.startDate, range.endDate, refreshTick])

  const isAdmin = data?.actor.role === 'admin'

  const periodTitle = useMemo(() => {
    const [y, m, d] = range.startDate.split('-').map(Number)
    const startUtc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0))
    if (viewMode === 'month') {
      return new Intl.DateTimeFormat('uk-UA', {
        timeZone: 'Europe/Kyiv',
        month: 'long',
        year: 'numeric',
      }).format(startUtc)
    }
    return `${range.startDate.split('-').reverse().join('.')} – ${range.endDate.split('-').reverse().join('.')}`
  }, [range.startDate, range.endDate, viewMode])

  const goPrev = () => {
    setLoading(true)
    if (viewMode === 'month') {
      setAnchorDate(`${shiftMonth(anchorDate.slice(0, 7), -1)}-01`)
    } else {
      setAnchorDate(shiftDate(anchorDate, -14))
    }
  }

  const goNext = () => {
    setLoading(true)
    if (viewMode === 'month') {
      setAnchorDate(`${shiftMonth(anchorDate.slice(0, 7), 1)}-01`)
    } else {
      setAnchorDate(shiftDate(anchorDate, 14))
    }
  }

  const goToday = () => {
    setLoading(true)
    setAnchorDate(initialDate)
  }

  const openCellModal = useCallback(
    (barber: MatrixBarber, date: string, cell: MatrixCell) => {
      if (!isAdmin) return
      setEditingCell({ barber, date, cell })
      setCellDayType(cell.dayType ?? (cell.isWorking ? 'working' : 'day_off'))
      setCellStart(cell.startTime || '10:00')
      setCellEnd(cell.endTime || '20:00')
      setCellNote(cell.note || '')
      setCellError(null)
      setCellConflict(null)
    },
    [isAdmin],
  )

  const submitCell = async (force = false) => {
    if (!editingCell) return
    setCellSaving(true)
    setCellError(null)

    try {
      const res = await fetch('/api/admin/work-schedule', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          barberId: editingCell.barber.id,
          date: editingCell.date,
          dayType: cellDayType,
          isWorking: cellDayType === 'working',
          startTime: cellStart,
          endTime: cellEnd,
          note: cellNote,
          force,
        }),
      })
      const json = (await res.json()) as { error?: string; conflictCount?: number }
      if (res.status === 409 && json.conflictCount) {
        setCellConflict(json.error || 'На цей час є активні записи.')
        return
      }
      if (!res.ok) {
        throw new Error(json.error || 'Не вдалося зберегти зміну.')
      }
      setEditingCell(null)
      setRefreshTick((t) => t + 1)
    } catch (err) {
      setCellError((err as Error).message)
    } finally {
      setCellSaving(false)
    }
  }

  const resetCellToDefault = async (force = false) => {
    if (!editingCell) return
    setCellSaving(true)
    setCellError(null)

    try {
      const params = new URLSearchParams({
        barberId: String(editingCell.barber.id),
        date: editingCell.date,
        ...(force ? { force: 'true' } : {}),
      })
      const res = await fetch(`/api/admin/work-schedule?${params.toString()}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      const json = (await res.json()) as { error?: string; conflictCount?: number }
      if (res.status === 409 && json.conflictCount) {
        setCellConflict(json.error || 'На цей час є активні записи.')
        return
      }
      if (!res.ok) {
        throw new Error(json.error || 'Не вдалося скинути зміну.')
      }
      setEditingCell(null)
      setRefreshTick((t) => t + 1)
    } catch (err) {
      setCellError((err as Error).message)
    } finally {
      setCellSaving(false)
    }
  }

  const openBulkModal = () => {
    const firstBarberId = data?.barbers[0]?.id ?? 0
    setBulkBarberId(firstBarberId)
    setBulkStartDate(range.startDate)
    setBulkEndDate(range.endDate)
    setBulkPattern('weekdays')
    setBulkStartTime('10:00')
    setBulkEndTime('20:00')
    setBulkNote('')
    setBulkError(null)
    setBulkConflict(null)
    setBulkOpen(true)
  }

  const submitBulk = async (force = false) => {
    setBulkSaving(true)
    setBulkError(null)

    try {
      const res = await fetch('/api/admin/work-schedule', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          barberId: bulkBarberId,
          startDate: bulkStartDate,
          endDate: bulkEndDate,
          pattern: bulkPattern,
          startTime: bulkStartTime,
          endTime: bulkEndTime,
          note: bulkNote,
          force,
        }),
      })
      const json = (await res.json()) as { error?: string; conflictCount?: number }
      if (res.status === 409 && json.conflictCount) {
        setBulkConflict(json.error || 'На обраний період є активні записи.')
        return
      }
      if (!res.ok) {
        throw new Error(json.error || 'Не вдалося застосувати масове заповнення.')
      }
      setBulkOpen(false)
      setRefreshTick((t) => t + 1)
    } catch (err) {
      setBulkError((err as Error).message)
    } finally {
      setBulkSaving(false)
    }
  }

  return (
    <div className={styles.wrapper}>
      <div className={styles.topBar}>
        <div className={styles.titleGroup}>
          <h1 className={styles.title}>Графік роботи</h1>
          <div className={styles.navControls}>
            <button type="button" className={styles.btn} onClick={goPrev} aria-label="Попередній період">
              ←
            </button>
            <span className={styles.periodLabel}>{periodTitle}</span>
            <button type="button" className={styles.btn} onClick={goNext} aria-label="Наступний період">
              →
            </button>
            <button type="button" className={styles.btn} onClick={goToday}>
              Сьогодні
            </button>
          </div>
        </div>

        <div className={styles.actionsRight}>
          <div className={styles.segmented} role="tablist" aria-label="Період матриці">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'month'}
              className={`${styles.segBtn} ${viewMode === 'month' ? styles.segBtnActive : ''}`}
              onClick={() => {
                setLoading(true)
                setViewMode('month')
              }}
            >
              Місяць
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === '2weeks'}
              className={`${styles.segBtn} ${viewMode === '2weeks' ? styles.segBtnActive : ''}`}
              onClick={() => {
                setLoading(true)
                setViewMode('2weeks')
              }}
            >
              2 тижні
            </button>
          </div>

          {isAdmin && (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary}`}
              onClick={openBulkModal}
            >
              Масове заповнення
            </button>
          )}

          <Link href="/admin/schedule" className={styles.btn}>
            📅 Журнал записів
          </Link>
        </div>
      </div>

      <div className={styles.legend}>
        <span className={styles.legendItem}>
          <span className={styles.overrideDot} />
          <span>Індивідуальна зміна / виняток на дату</span>
        </span>
        {!isAdmin && <span>Режим перегляду (зміни вносить адміністратор)</span>}
      </div>

      {error && <div className={styles.errorBanner}>{error}</div>}

      {loading && !data ? (
        <p style={{ color: '#a1a1aa', fontSize: '14px' }}>Завантаження графіка...</p>
      ) : (
        <div className={styles.matrixScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th className={styles.cornerTh}>Майстер</th>
                {(data?.dates ?? []).map((dateStr) => {
                  const dow = getDow(dateStr)
                  const isWeekend = dow === 0 || dow === 6
                  const isToday = dateStr === initialDate
                  const dayNum = dateStr.slice(8, 10)
                  return (
                    <th
                      key={dateStr}
                      className={`${styles.dateTh} ${isWeekend ? styles.dateThWeekend : ''} ${isToday ? styles.dateThToday : ''}`}
                    >
                      <div className={styles.dateDow}>{WEEKDAY_SHORT_UK[dow]}</div>
                      <div className={styles.dateNum}>{dayNum}</div>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {(data?.barbers ?? []).map((barber) => (
                <tr key={barber.id}>
                  <td className={styles.barberTd}>
                    <div className={styles.barberInfo}>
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
                        {barber.summary && (
                          <div className={styles.barberSummary}>
                            Роб: {barber.summary.workingTotal}
                            {barber.summary.workingShort > 0
                              ? ` (неповн: ${barber.summary.workingShort})`
                              : ''}{' '}
                            · Лік: {barber.summary.sickLeave} · Відп: {barber.summary.vacation}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>

                  {(data?.dates ?? []).map((dateStr) => {
                    const key = `${barber.id}:${dateStr}`
                    const cell = data?.cells[key] ?? {
                      dayType: 'day_off' as WorkDayType,
                      isWorking: false,
                      startTime: null,
                      endTime: null,
                      isOverride: false,
                      note: null,
                      activeAppointments: 0,
                    }
                    const dow = getDow(dateStr)
                    const isWeekend = dow === 0 || dow === 6
                    const isToday = dateStr === initialDate
                    const titleParts = [
                      barber.name,
                      dateStr.split('-').reverse().join('.'),
                      getDayTypeTitle(cell),
                      cell.note ? `(${cell.note})` : '',
                      cell.activeAppointments > 0 ? `Записів: ${cell.activeAppointments}` : '',
                    ].filter(Boolean)

                    return (
                      <td
                        key={key}
                        className={`${styles.cellTd} ${isWeekend ? styles.cellTdWeekend : ''} ${isToday ? styles.cellTdToday : ''}`}
                      >
                        <button
                          type="button"
                          disabled={!isAdmin}
                          title={titleParts.join(' · ')}
                          onClick={() => openCellModal(barber, dateStr, cell)}
                          className={`${styles.cellBtn} ${getCellClassByDayType(cell)} ${cell.isOverride ? styles.cellBtnOverride : ''}`}
                        >
                          {cell.isOverride && <span className={styles.cellOverrideDot} />}
                          <span>{compactHours(cell)}</span>
                          {cell.activeAppointments > 0 && (
                            <span className={styles.cellApptBadge}>
                              {cell.activeAppointments} зап.
                            </span>
                          )}
                        </button>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editingCell && (
        <div className={styles.modalBackdrop} onClick={() => setEditingCell(null)}>
          <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
            <h2 className={styles.modalTitle}>{editingCell.barber.name}</h2>
            <p className={styles.modalSubtitle}>
              Дата: {editingCell.date.split('-').reverse().join('.')}
            </p>

            <div className={styles.formGroup}>
              <div className={styles.modalTabs} role="tablist" aria-label="Статус дня">
                {(
                  [
                    { key: 'working', label: 'Робочий' },
                    { key: 'day_off', label: 'Вихідний' },
                    { key: 'sick_leave', label: 'Лікарняний' },
                    { key: 'vacation', label: 'Відпустка' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={cellDayType === tab.key}
                    className={`${styles.modalTabBtn} ${cellDayType === tab.key ? styles.modalTabBtnActive : ''}`}
                    onClick={() => {
                      setCellDayType(tab.key)
                      setCellConflict(null)
                    }}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {cellDayType === 'working' && (
              <div className={`${styles.formGroup} ${styles.row2}`}>
                <div>
                  <label className={styles.label}>Початок зміни</label>
                  <select
                    className={styles.select}
                    value={cellStart}
                    onChange={(e) => {
                      setCellStart(e.target.value)
                      setCellConflict(null)
                    }}
                  >
                    {TIME_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={styles.label}>Кінець зміни</label>
                  <select
                    className={styles.select}
                    value={cellEnd}
                    onChange={(e) => {
                      setCellEnd(e.target.value)
                      setCellConflict(null)
                    }}
                  >
                    {TIME_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className={styles.formGroup}>
              <label className={styles.label}>Примітка (необовʼязково)</label>
              <input
                type="text"
                className={styles.input}
                placeholder="Напр.: Відпустка, Скорочений день"
                value={cellNote}
                onChange={(e) => setCellNote(e.target.value)}
              />
            </div>

            {cellError && <div className={styles.errorBanner}>{cellError}</div>}
            {cellConflict && (
              <div className={styles.conflictBox}>
                <div>{cellConflict}</div>
              </div>
            )}

            <div className={styles.modalFooter}>
              {editingCell.cell.isOverride && (
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnDanger}`}
                  disabled={cellSaving}
                  onClick={() => resetCellToDefault(Boolean(cellConflict))}
                >
                  Скинути до стандартного
                </button>
              )}
              <button
                type="button"
                className={styles.btn}
                disabled={cellSaving}
                onClick={() => setEditingCell(null)}
              >
                Скасувати
              </button>
              {cellConflict ? (
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnDanger}`}
                  disabled={cellSaving}
                  onClick={() => submitCell(true)}
                >
                  Все одно зберегти
                </button>
              ) : (
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnPrimary}`}
                  disabled={cellSaving}
                  onClick={() => submitCell(false)}
                >
                  {cellSaving ? 'Збереження...' : 'Зберегти'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {bulkOpen && (
        <div className={styles.modalBackdrop} onClick={() => setBulkOpen(false)}>
          <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
            <h2 className={styles.modalTitle}>Масове заповнення графіка</h2>
            <p className={styles.modalSubtitle}>
              Застосуйте шаблон змін для обраного майстра на діапазон дат.
            </p>

            <div className={styles.formGroup}>
              <label className={styles.label}>Барбер</label>
              <select
                className={styles.select}
                value={bulkBarberId}
                onChange={(e) => {
                  setBulkBarberId(Number(e.target.value))
                  setBulkConflict(null)
                }}
              >
                {(data?.barbers ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div className={`${styles.formGroup} ${styles.row2}`}>
              <div>
                <label className={styles.label}>Від дати</label>
                <input
                  type="date"
                  className={styles.input}
                  value={bulkStartDate}
                  onChange={(e) => {
                    setBulkStartDate(e.target.value)
                    setBulkConflict(null)
                  }}
                />
              </div>
              <div>
                <label className={styles.label}>До дати</label>
                <input
                  type="date"
                  className={styles.input}
                  value={bulkEndDate}
                  onChange={(e) => {
                    setBulkEndDate(e.target.value)
                    setBulkConflict(null)
                  }}
                />
              </div>
            </div>

            <div className={styles.formGroup}>
              <label className={styles.label}>Шаблон графіка</label>
              <select
                className={styles.select}
                value={bulkPattern}
                onChange={(e) => {
                  setBulkPattern(e.target.value as BulkSchedulePattern)
                  setBulkConflict(null)
                }}
              >
                <option value="weekdays">Пн–Пт (робочі будні, Сб–Нд вихідні)</option>
                <option value="2_2">2 через 2 (від дати початку)</option>
                <option value="5_2">5 через 2 (від дати початку)</option>
                <option value="daily">Щодня робочий</option>
                <option value="days_off">Усі дні вихідні</option>
                <option value="sick_leave">Лікарняний</option>
                <option value="vacation">Відпустка</option>
              </select>
            </div>

            {bulkPattern !== 'days_off' &&
              bulkPattern !== 'sick_leave' &&
              bulkPattern !== 'vacation' && (
              <div className={`${styles.formGroup} ${styles.row2}`}>
                <div>
                  <label className={styles.label}>Початок зміни</label>
                  <select
                    className={styles.select}
                    value={bulkStartTime}
                    onChange={(e) => {
                      setBulkStartTime(e.target.value)
                      setBulkConflict(null)
                    }}
                  >
                    {TIME_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={styles.label}>Кінець зміни</label>
                  <select
                    className={styles.select}
                    value={bulkEndTime}
                    onChange={(e) => {
                      setBulkEndTime(e.target.value)
                      setBulkConflict(null)
                    }}
                  >
                    {TIME_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className={styles.formGroup}>
              <label className={styles.label}>Примітка (необовʼязково)</label>
              <input
                type="text"
                className={styles.input}
                placeholder="Напр.: Графік 2/2, Відпустка"
                value={bulkNote}
                onChange={(e) => setBulkNote(e.target.value)}
              />
            </div>

            {bulkError && <div className={styles.errorBanner}>{bulkError}</div>}
            {bulkConflict && <div className={styles.conflictBox}>{bulkConflict}</div>}

            <div className={styles.modalFooter}>
              <button
                type="button"
                className={styles.btn}
                disabled={bulkSaving}
                onClick={() => setBulkOpen(false)}
              >
                Скасувати
              </button>
              {bulkConflict ? (
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnDanger}`}
                  disabled={bulkSaving}
                  onClick={() => submitBulk(true)}
                >
                  Все одно застосувати
                </button>
              ) : (
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnPrimary}`}
                  disabled={bulkSaving}
                  onClick={() => submitBulk(false)}
                >
                  {bulkSaving ? 'Застосування...' : 'Застосувати'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
