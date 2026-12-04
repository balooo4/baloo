'use client'

import { useStepNav } from '@payloadcms/ui'
import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'

import type { AnalyticsResult } from '@/lib/analytics'

import styles from './AnalyticsDashboard.module.css'

type PeriodMode = 'day' | 'week' | 'month' | 'custom'

type AnalyticsResponse = AnalyticsResult & {
  from: string
  to: string
  actor: {
    role: 'admin' | 'barber'
    barberProfileId: number | null
  }
  barberOptions: Array<{ id: number; name: string }>
  cosmeticsSales?: {
    completedCount: number
    totalAmount: number
  }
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

function getWeekBounds(dateStr: string): { from: string; to: string } {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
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

function getSpanDays(fromStr: string, toStr: string): number {
  const [fy, fm, fd] = fromStr.split('-').map(Number)
  const [ty, tm, td] = toStr.split('-').map(Number)
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000) + 1
}

function fmtUah(amount: number): string {
  return `${new Intl.NumberFormat('uk-UA').format(amount)} ₴`
}

function fmtHours(minutes: number): string {
  const h = Math.round((minutes / 60) * 10) / 10
  return `${h} год`
}

function pluralizeUk(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(n) % 100
  const last = abs % 10
  if (abs > 10 && abs < 20) return many
  if (last === 1) return one
  if (last >= 2 && last <= 4) return few
  return many
}

export function AnalyticsDashboard({ initialDate }: { initialDate: string }) {
  const { setStepNav } = useStepNav()

  useEffect(() => {
    setStepNav([{ label: 'Аналітика' }])
  }, [setStepNav])

  const [periodMode, setPeriodMode] = useState<PeriodMode>('month')
  const [anchorDate, setAnchorDate] = useState(initialDate)
  const [customFrom, setCustomFrom] = useState(getMonthBounds(initialDate).from)
  const [customTo, setCustomTo] = useState(getMonthBounds(initialDate).to)
  const [selectedBarberId, setSelectedBarberId] = useState<string>('all')
  const [activeChartOverlay, setActiveChartOverlay] = useState<{
    date: string
    pinned: boolean
    left: number
    top: number
  } | null>(null)
  const chartWrapRef = useRef<HTMLDivElement | null>(null)

  const computeBarCoords = (barEl: HTMLElement) => {
    const cardEl = chartWrapRef.current
    if (!cardEl) return null
    const cardRect = cardEl.getBoundingClientRect()
    const barRect = barEl.getBoundingClientRect()
    const rawCenterX = barRect.left - cardRect.left + barRect.width / 2
    const minX = Math.min(120, Math.max(96, Math.floor(cardRect.width * 0.34)))
    const maxX = Math.max(minX, cardRect.width - minX)
    const clampedLeft = Math.max(minX, Math.min(maxX, rawCenterX))
    const top = Math.max(12, barRect.top - cardRect.top - 8)
    return { left: clampedLeft, top }
  }

  useEffect(() => {
    if (!activeChartOverlay?.pinned) return
    const handleMouseDown = (e: MouseEvent) => {
      if (chartWrapRef.current && !chartWrapRef.current.contains(e.target as Node)) {
        setActiveChartOverlay(null)
      }
    }
    document.addEventListener('mousedown', handleMouseDown)
    return () => document.removeEventListener('mousedown', handleMouseDown)
  }, [activeChartOverlay?.pinned])

  const [state, setState] = useState<{
    key: string | null
    data: AnalyticsResponse | null
    error: string | null
  }>({ key: null, data: null, error: null })

  const range = useMemo(() => {
    if (periodMode === 'day') return { from: anchorDate, to: anchorDate }
    if (periodMode === 'week') return getWeekBounds(anchorDate)
    if (periodMode === 'month') return getMonthBounds(anchorDate)
    return { from: customFrom, to: customTo }
  }, [periodMode, anchorDate, customFrom, customTo])

  const requestKey = `${range.from}:${range.to}:${selectedBarberId}`

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({
      from: range.from,
      to: range.to,
    })
    if (selectedBarberId !== 'all') {
      params.set('barberId', selectedBarberId)
    }

    fetch(`/api/admin/analytics?${params.toString()}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (res) => {
        const json = (await res.json()) as AnalyticsResponse & { error?: string }
        if (controller.signal.aborted) return
        if (!res.ok) {
          setState((prev) => ({
            key: requestKey,
            data: prev.data,
            error: json.error || 'Не вдалося завантажити аналітику.',
          }))
          return
        }
        setState({ key: requestKey, data: json, error: null })
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return
        if (controller.signal.aborted) return
        setState((prev) => ({
          key: requestKey,
          data: prev.data,
          error: 'Помилка зʼєднання з сервером.',
        }))
      })

    return () => controller.abort()
  }, [range.from, range.to, selectedBarberId, requestKey])

  const data = state.data
  const loading = state.key !== requestKey
  const error = state.error
  const isAdmin = data?.actor.role === 'admin'
  const myBarberRow = !isAdmin ? data?.barbers[0] : undefined

  const periodLabel = useMemo(() => {
    if (periodMode === 'month') {
      const [y, m] = anchorDate.split('-').map(Number)
      return new Intl.DateTimeFormat('uk-UA', {
        timeZone: 'Europe/Kyiv',
        month: 'long',
        year: 'numeric',
      }).format(new Date(Date.UTC(y, m - 1, 15, 12, 0, 0)))
    }
    if (periodMode === 'day') {
      return range.from.split('-').reverse().join('.')
    }
    return `${range.from.split('-').reverse().join('.')} – ${range.to.split('-').reverse().join('.')}`
  }, [periodMode, anchorDate, range.from, range.to])

  const stepPeriod = (dir: -1 | 1) => {
    if (periodMode === 'day') {
      setAnchorDate((d) => shiftDate(d, dir))
    } else if (periodMode === 'week') {
      setAnchorDate((d) => shiftDate(d, dir * 7))
    } else if (periodMode === 'month') {
      setAnchorDate((d) => `${shiftMonth(d.slice(0, 7), dir)}-01`)
    } else {
      const span = Math.max(1, getSpanDays(customFrom, customTo))
      setCustomFrom((f) => shiftDate(f, dir * span))
      setCustomTo((t) => shiftDate(t, dir * span))
    }
  }

  const maxDailyRevenue = useMemo(() => {
    if (!data?.daily.length) return 1
    return Math.max(
      1,
      ...data.daily.map((d) => Math.max(d.actualRevenue, d.expectedRevenue)),
    )
  }, [data])

  return (
    <div className={styles.wrapper}>
      <div className={styles.topBar}>
        <div className={styles.titleGroup}>
          <h1 className={styles.title}>Аналітика</h1>
          <div className={styles.controls}>
            <button type="button" className={styles.btn} onClick={() => stepPeriod(-1)}>
              ←
            </button>
            <span className={styles.periodLabel}>{periodLabel}</span>
            <button type="button" className={styles.btn} onClick={() => stepPeriod(1)}>
              →
            </button>
          </div>
        </div>

        <div className={styles.controls}>
          <div className={styles.segmented} role="tablist" aria-label="Період аналітики">
            {(
              [
                { key: 'day', label: 'Сьогодні' },
                { key: 'week', label: 'Тиждень' },
                { key: 'month', label: 'Місяць' },
                { key: 'custom', label: 'Період' },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={periodMode === item.key}
                className={`${styles.segBtn} ${periodMode === item.key ? styles.segBtnActive : ''}`}
                onClick={() => {
                  setPeriodMode(item.key)
                  if (item.key === 'day') {
                    setAnchorDate(initialDate)
                  }
                }}
              >
                {item.label}
              </button>
            ))}
          </div>

          {periodMode === 'custom' && (
            <>
              <input
                type="date"
                className={styles.dateInput}
                value={customFrom}
                onChange={(e) => {
                  const val = e.target.value
                  if (!val) return
                  setCustomFrom(val)
                  if (val > customTo) setCustomTo(val)
                }}
              />
              <input
                type="date"
                className={styles.dateInput}
                value={customTo}
                onChange={(e) => {
                  const val = e.target.value
                  if (!val) return
                  if (val < customFrom) setCustomFrom(val)
                  setCustomTo(val)
                }}
              />
            </>
          )}

          {isAdmin && (data?.barberOptions.length ?? 0) > 0 && (
            <select
              className={styles.select}
              aria-label="Фільтр по майстру"
              value={selectedBarberId}
              onChange={(e) => setSelectedBarberId(e.target.value)}
            >
              <option value="all">Усі майстри</option>
              {data?.barberOptions.map((b) => (
                <option key={b.id} value={String(b.id)}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {error && <div className={styles.errorBox}>{error}</div>}

      {loading && !data ? (
        <p style={{ color: 'var(--theme-elevation-500)', fontSize: '14px' }}>
          Завантаження аналітики...
        </p>
      ) : data ? (
        <>
          {isAdmin ? (
            <div className={styles.kpiGrid}>
              <div className={`${styles.kpiCard} ${styles.kpiCardAccent}`}>
                <div className={styles.kpiLabel}>Фактична каса (Завершено)</div>
                <div className={styles.kpiValue}>{fmtUah(data.summary.actualRevenue)}</div>
                <div className={styles.kpiSub}>
                  Очікується (бронювання): {fmtUah(data.summary.expectedRevenue)}
                </div>
              </div>
              <div className={styles.kpiCard}>
                <div className={styles.kpiLabel}>Дохід барбершопу</div>
                <div className={styles.kpiValue}>{fmtUah(data.summary.shopNetRevenue)}</div>
                <div className={styles.kpiSub}>Після вирахування % майстрів</div>
              </div>
              <div className={styles.kpiCard}>
                <div className={styles.kpiLabel}>До виплати майстрам</div>
                <div className={styles.kpiValue}>{fmtUah(data.summary.barberShare)}</div>
                <div className={styles.kpiSub}>За завершеними візитами</div>
              </div>
              <div className={styles.kpiCard}>
                <div className={styles.kpiLabel}>Візити / Неявки</div>
                <div className={styles.kpiValue}>
                  {data.summary.completedCount} / {data.summary.noShowCount}
                </div>
                <div className={styles.kpiSub}>
                  Завантаженість: {data.summary.utilizationPercent}% · Майбутніх:{' '}
                  {data.summary.expectedCount}
                </div>
              </div>
              {data.cosmeticsSales && (
                <Link
                  href="/admin/collections/orders"
                  className={styles.kpiCard}
                  style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}
                >
                  <div className={styles.kpiLabel}>Продажі косметики (Видано) →</div>
                  <div className={styles.kpiValue}>{fmtUah(data.cosmeticsSales.totalAmount)}</div>
                  <div className={styles.kpiSub}>
                    Видано замовлень: {data.cosmeticsSales.completedCount}
                  </div>
                </Link>
              )}
            </div>
          ) : (
            <div className={styles.kpiGrid}>
              <div className={`${styles.kpiCard} ${styles.kpiCardAccent}`}>
                <div className={styles.kpiLabel}>
                  Твій заробіток ({myBarberRow?.commissionPercent ?? 45}%)
                </div>
                <div className={styles.kpiValue}>{fmtUah(data.summary.barberShare)}</div>
                <div className={styles.kpiSub}>
                  Очікується ще: +
                  {fmtUah(
                    Math.round(
                      (data.summary.expectedRevenue * (myBarberRow?.commissionPercent ?? 45)) / 100,
                    ),
                  )}
                </div>
              </div>
              <div className={styles.kpiCard}>
                <div className={styles.kpiLabel}>Надано послуг</div>
                <div className={styles.kpiValue}>{fmtUah(data.summary.actualRevenue)}</div>
                <div className={styles.kpiSub}>
                  Очікується: {fmtUah(data.summary.expectedRevenue)}
                </div>
              </div>
              <div className={styles.kpiCard}>
                <div className={styles.kpiLabel}>Візити / Неявки</div>
                <div className={styles.kpiValue}>
                  {data.summary.completedCount} / {data.summary.noShowCount}
                </div>
                <div className={styles.kpiSub}>
                  Майбутніх: {data.summary.expectedCount} · Скасовано: {data.summary.cancelledCount}
                </div>
              </div>
            </div>
          )}

          <div className={styles.panel} ref={chartWrapRef}>
            <div className={styles.panelHeader}>
              <h2 className={styles.panelTitle}>Виручка по днях</h2>
              <div className={styles.chartLegend}>
                <span className={styles.legendItem}>
                  <span className={styles.swatchActual} />
                  <span>Фактична каса (Завершено)</span>
                </span>
                <span className={styles.legendItem}>
                  <span className={styles.swatchExpected} />
                  <span>Очікується (Незавершені)</span>
                </span>
              </div>
            </div>

            <div className={styles.chartWrap}>
              <div className={styles.chartBars}>
                {data.daily.map((d) => {
                  const actualH = Math.round((d.actualRevenue / maxDailyRevenue) * 100)
                  const expectedH = Math.round((d.expectedRevenue / maxDailyRevenue) * 100)
                  const dayLabel = d.date.slice(8, 10)
                  const isActive = activeChartOverlay?.date === d.date
                  return (
                    <button
                      key={d.date}
                      type="button"
                      onMouseEnter={(e) => {
                        if (activeChartOverlay?.pinned) return
                        const coords = computeBarCoords(e.currentTarget)
                        if (coords) {
                          setActiveChartOverlay({ date: d.date, pinned: false, ...coords })
                        }
                      }}
                      onMouseLeave={() => {
                        setActiveChartOverlay((prev) => (prev && !prev.pinned ? null : prev))
                      }}
                      onFocus={(e) => {
                        if (activeChartOverlay?.pinned) return
                        const coords = computeBarCoords(e.currentTarget)
                        if (coords) {
                          setActiveChartOverlay({ date: d.date, pinned: false, ...coords })
                        }
                      }}
                      onBlur={() => {
                        setActiveChartOverlay((prev) => (prev && !prev.pinned ? null : prev))
                      }}
                      onClick={(e) => {
                        if (activeChartOverlay?.pinned && activeChartOverlay.date === d.date) {
                          setActiveChartOverlay(null)
                          return
                        }
                        const coords = computeBarCoords(e.currentTarget)
                        if (coords) {
                          setActiveChartOverlay({ date: d.date, pinned: true, ...coords })
                        }
                      }}
                      className={`${styles.chartCol} ${isActive ? styles.chartColActive : ''}`}
                    >
                      <div className={styles.barTrack}>
                        <div
                          className={styles.barActual}
                          style={{ height: `${Math.max(actualH, d.actualRevenue > 0 ? 4 : 2)}%` }}
                        />
                        {d.expectedRevenue > 0 && (
                          <div
                            className={styles.barExpected}
                            style={{ height: `${Math.max(expectedH, 4)}%` }}
                          />
                        )}
                      </div>
                      <span className={styles.barDate}>{dayLabel}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {(() => {
              const point = activeChartOverlay
                ? data.daily.find((d) => d.date === activeChartOverlay.date)
                : null
              if (!point || !activeChartOverlay) return null
              const hasAny = point.completedCount > 0 || point.expectedCount > 0
              const journalHref = `/admin/schedule?date=${point.date}&view=list${
                selectedBarberId !== 'all' ? `&barberId=${selectedBarberId}` : ''
              }`
              return (
                <div
                  className={`${styles.floatingChartCard} ${
                    activeChartOverlay.pinned
                      ? styles.floatingChartCardPinned
                      : styles.floatingChartCardHover
                  }`}
                  style={{ left: `${activeChartOverlay.left}px`, top: `${activeChartOverlay.top}px` }}
                >
                  <div style={{ fontWeight: 700, marginBottom: '3px' }}>
                    {point.date.split('-').reverse().join('.')}
                  </div>
                  <div>
                    Факт: <strong>{fmtUah(point.actualRevenue)}</strong> ({point.completedCount}{' '}
                    {pluralizeUk(point.completedCount, 'візит', 'візити', 'візитів')})
                  </div>
                  <div style={{ color: 'var(--theme-elevation-500)' }}>
                    Очікується: <strong>{fmtUah(point.expectedRevenue)}</strong> (
                    {point.expectedCount}{' '}
                    {pluralizeUk(
                      point.expectedCount,
                      'незавершений',
                      'незавершені',
                      'незавершених',
                    )}
                    )
                  </div>
                  {activeChartOverlay.pinned && hasAny && (
                    <Link href={journalHref} className={styles.drillLink}>
                      Перейти в журнал →
                    </Link>
                  )}
                </div>
              )
            })()}
          </div>

          {isAdmin && (
            <div className={styles.panel}>
              <h2 className={styles.panelTitle}>Показники по майстрах</h2>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Майстер</th>
                      <th>Візитів</th>
                      <th>Неявок</th>
                      <th>Змін (год)</th>
                      <th>Завантаженість</th>
                      <th>Каса</th>
                      <th>% майстра</th>
                      <th>Заробіток майстра</th>
                      <th>Дохід закладу</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.barbers.map((row) => (
                      <tr key={row.barberId}>
                        <td style={{ fontWeight: 600 }}>{row.name}</td>
                        <td>{row.completedCount}</td>
                        <td>{row.noShowCount}</td>
                        <td>
                          {row.workedDays} ({fmtHours(row.scheduledMinutes)})
                        </td>
                        <td>{row.utilizationPercent}%</td>
                        <td style={{ fontWeight: 600 }}>{fmtUah(row.actualRevenue)}</td>
                        <td>{row.commissionPercent}%</td>
                        <td className={styles.goldText}>
                          {fmtUah(row.barberShare)}
                        </td>
                        <td>{fmtUah(row.shopNetRevenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className={styles.twoCol}>
            <div className={styles.panel}>
              <h2 className={styles.panelTitle}>Популярні послуги</h2>
              {data.topServices.length === 0 ? (
                <p style={{ color: 'var(--theme-elevation-500)', fontSize: '13px', margin: 0 }}>
                  За обраний період завершених послуг ще немає.
                </p>
              ) : (
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Послуга</th>
                        <th>Кількість</th>
                        <th>Сума</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.topServices.map((svc) => (
                        <tr key={svc.serviceId}>
                          <td style={{ fontWeight: 600 }}>{svc.title}</td>
                          <td>{svc.count}</td>
                          <td>{fmtUah(svc.revenue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className={styles.panel}>
              <h2 className={styles.panelTitle}>Клієнти (Нові vs Постійні)</h2>
              <div className={styles.retentionRow}>
                <span>Нові клієнти (перший завершений візит)</span>
                <strong>{data.summary.newClientsCount}</strong>
              </div>
              <div className={styles.retentionRow}>
                <span>Постійні клієнти (повторний візит)</span>
                <strong className={styles.goldText}>{data.summary.returningClientsCount}</strong>
              </div>
              <div className={styles.retentionRow}>
                <span>Середній чек за період</span>
                <strong>{fmtUah(data.summary.averageCheck)}</strong>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}
