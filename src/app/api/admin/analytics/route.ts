import configPromise from '@payload-config'
import { NextResponse } from 'next/server'
import { getPayload } from 'payload'

import { isAdminUser } from '@/access'
import { aggregateAnalytics } from '@/lib/analytics'
import {
  getKyivDateString,
  getKyivDayRangeUtc,
  isValidDateString,
} from '@/lib/availability'
import { extractRelationshipId } from '@/lib/booking'
import { getMediaUrl } from '@/lib/storefront'
import { getEffectiveWorkHoursMap, shiftDateString } from '@/lib/work-schedule'

export async function GET(request: Request) {
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: request.headers })
  if (!user) {
    return NextResponse.json({ error: 'Необхідна авторизація.' }, { status: 401 })
  }

  const isAdmin = isAdminUser(user)
  const barberProfileId = extractRelationshipId(
    (user as { barberProfile?: unknown }).barberProfile,
  )
  if (!isAdmin && !barberProfileId) {
    return NextResponse.json(
      { error: 'Профіль барбера не привʼязаний до облікового запису.' },
      { status: 403 },
    )
  }

  const { searchParams } = new URL(request.url)
  const today = getKyivDateString(new Date())
  const monthPrefix = today.slice(0, 7)
  const [y, m] = monthPrefix.split('-').map(Number)
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate()

  const from = searchParams.get('from') || `${monthPrefix}-01`
  const to = searchParams.get('to') || `${monthPrefix}-${String(daysInMonth).padStart(2, '0')}`

  if (!isValidDateString(from) || !isValidDateString(to)) {
    return NextResponse.json(
      { error: 'Параметри from та to мають бути у форматі YYYY-MM-DD.' },
      { status: 400 },
    )
  }

  if (from > to) {
    return NextResponse.json(
      { error: 'Дата "З" не може бути пізнішою за дату "По".' },
      { status: 400 },
    )
  }

  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  const spanDays =
    Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000) + 1
  if (spanDays > 90) {
    return NextResponse.json(
      { error: 'Максимальний період для аналітики — 90 днів.' },
      { status: 400 },
    )
  }

  const dates: string[] = []
  let cursor = from
  while (cursor <= to && dates.length < 90) {
    dates.push(cursor)
    cursor = shiftDateString(cursor, 1)
  }

  const requestedBarberIdParam = searchParams.get('barberId')
  const requestedBarberId =
    isAdmin && requestedBarberIdParam && /^\d+$/.test(requestedBarberIdParam)
      ? Number(requestedBarberIdParam)
      : null

  // Strict server-side role isolation: barbers only see their own profile
  const effectiveBarberFilterId = isAdmin ? requestedBarberId : barberProfileId

  const rangeStartIso = getKyivDayRangeUtc(from).dayStartUtc.toISOString()
  const rangeEndIso = getKyivDayRangeUtc(to).dayEndUtc.toISOString()

  const [settings, allActiveBarbersRes, servicesRes] = await Promise.all([
    payload.findGlobal({
      slug: 'site-settings',
      depth: 0,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'barbers',
      where: isAdmin
        ? { isActive: { equals: true } }
        : { id: { equals: barberProfileId! } },
      sort: 'id',
      limit: 50,
      depth: 1,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'services',
      limit: 200,
      depth: 0,
      overrideAccess: true,
    }),
  ])

  const targetBarbers = effectiveBarberFilterId
    ? allActiveBarbersRes.docs.filter((b) => b.id === effectiveBarberFilterId)
    : allActiveBarbersRes.docs

  const targetBarberIds = targetBarbers.map((b) => b.id)

  const [appointmentsRes, blockedRes, effectiveHoursMap] =
    targetBarberIds.length === 0
      ? [{ docs: [] }, { docs: [] }, new Map()]
      : await Promise.all([
          payload.find({
            collection: 'appointments',
            where: {
              and: [
                { barber: { in: targetBarberIds } },
                { startTime: { less_than: rangeEndIso } },
                { endTime: { greater_than: rangeStartIso } },
              ],
            },
            limit: 2000,
            depth: 0,
            overrideAccess: true,
          }),
          payload.find({
            collection: 'blocked-slots',
            where: {
              and: [
                { barber: { in: targetBarberIds } },
                { startTime: { less_than: rangeEndIso } },
                { endTime: { greater_than: rangeStartIso } },
              ],
            },
            limit: 1000,
            depth: 0,
            overrideAccess: true,
          }),
          getEffectiveWorkHoursMap(payload, targetBarbers, dates),
        ])

  // Determine returning vs new clients based on whether they had any completed visit before rangeStartIso
  const completedClientIds = Array.from(
    new Set(
      appointmentsRes.docs
        .filter((a) => a.status === 'completed')
        .map((a) => extractRelationshipId(a.client))
        .filter((id): id is number => id !== null),
    ),
  )

  const firstCompletedByClientId = new Map<number, string>()
  if (completedClientIds.length > 0) {
    const priorCompletedRes = await payload.find({
      collection: 'appointments',
      where: {
        and: [
          { client: { in: completedClientIds } },
          { status: { equals: 'completed' } },
          { startTime: { less_than: rangeStartIso } },
        ],
      },
      limit: 1000,
      depth: 0,
      overrideAccess: true,
    })

    for (const prior of priorCompletedRes.docs) {
      const cId = extractRelationshipId(prior.client)
      if (cId !== null && !firstCompletedByClientId.has(cId)) {
        firstCompletedByClientId.set(cId, prior.startTime)
      }
    }
  }

  const analytics = aggregateAnalytics({
    barbers: targetBarbers.map((b) => ({
      id: b.id,
      name: b.name,
      photoUrl: getMediaUrl(b.photo),
      commissionPercent: b.commissionPercent ?? null,
      bufferMinutes: b.bufferMinutes ?? 0,
    })),
    appointments: appointmentsRes.docs,
    blockedSlots: blockedRes.docs,
    services: servicesRes.docs.map((s) => ({
      id: s.id,
      title: s.title,
      price: s.price,
    })),
    effectiveHoursMap,
    dates,
    globalDefaultCommissionPercent: settings.defaultBarberCommissionPercent ?? 45,
    firstCompletedByClientId,
    rangeStartIso,
  })

  if (!isAdmin) {
    const { shopNetRevenue: _omitSummaryShopNet, ...barberSummary } = analytics.summary
    return NextResponse.json({
      from,
      to,
      actor: {
        role: 'barber',
        barberProfileId,
      },
      barberOptions: [],
      summary: barberSummary,
      barbers: analytics.barbers.map(({ shopNetRevenue: _omitBarberShopNet, ...rest }) => rest),
      daily: analytics.daily,
      topServices: analytics.topServices,
    })
  }

  const completedOrdersRes = await payload.find({
    collection: 'orders',
    where: {
      and: [
        { status: { equals: 'completed' } },
        { createdAt: { greater_than_equal: rangeStartIso } },
        { createdAt: { less_than: rangeEndIso } },
      ],
    },
    limit: 2000,
    depth: 0,
    overrideAccess: true,
  })

  const cosmeticsSales = {
    completedCount: completedOrdersRes.docs.length,
    totalAmount: completedOrdersRes.docs.reduce(
      (sum, ord) => sum + (typeof ord.totalAmount === 'number' ? ord.totalAmount : 0),
      0,
    ),
  }

  return NextResponse.json({
    from,
    to,
    actor: {
      role: 'admin',
      barberProfileId,
    },
    barberOptions: allActiveBarbersRes.docs.map((b) => ({ id: b.id, name: b.name })),
    cosmeticsSales,
    ...analytics,
  })
}
