import type { Metadata } from 'next'
import Link from 'next/link'

import { BookingFlow, type BookingBarberOption, type BookingServiceOption } from '@/components/BookingFlow'
import { getKyivDateString, SHOP_TIMEZONE } from '@/lib/availability'
import { extractRelationshipId } from '@/lib/booking'
import { resolveBarberGradeInfo } from '@/lib/pricing'
import {
  getActiveBarbers,
  getActiveServices,
  getMediaUrl,
  getSiteSettings,
} from '@/lib/storefront'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  return {
    title: 'Онлайн-запис',
    description:
      settings.defaultSeo?.metaDescription ||
      'Оберіть послугу, майстра та зручний час для візиту до Baloo Barbers.',
  }
}

function buildKyivDateOptions(days = 15) {
  const now = new Date()
  const todayKyiv = getKyivDateString(now)
  const [y, m, d] = todayKyiv.split('-').map(Number)

  const weekdayFmt = new Intl.DateTimeFormat('uk-UA', {
    timeZone: SHOP_TIMEZONE,
    weekday: 'short',
  })
  const dayFmt = new Intl.DateTimeFormat('uk-UA', {
    timeZone: SHOP_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
  })

  return Array.from({ length: days }, (_, idx) => {
    // Use midday UTC so Europe/Kyiv calendar day always matches UTC calendar day.
    const ref = new Date(Date.UTC(y, m - 1, d + idx, 12, 0, 0))
    return {
      date: ref.toISOString().slice(0, 10),
      weekdayShort: weekdayFmt.format(ref),
      dayLabel: dayFmt.format(ref),
      isToday: idx === 0,
    }
  })
}

export default async function BookingPage({
  searchParams,
}: {
  searchParams: Promise<{ barberId?: string }>
}) {
  const [settings, services, barbers, query] = await Promise.all([
    getSiteSettings(),
    getActiveServices(),
    getActiveBarbers(),
    searchParams,
  ])

  const bookingEnabled = settings.bookingEnabled !== false

  const initialBarberId =
    query.barberId && /^\d+$/.test(query.barberId) ? Number(query.barberId) : null

  const serviceOptions: BookingServiceOption[] = services.map((s) => ({
    id: s.id,
    title: s.title,
    durationMinutes: s.durationMinutes,
    price: s.price,
    gradeOverrides: (s.gradeOverrides ?? []).map((row) => ({
      gradeId: extractRelationshipId(row.grade),
      price: row.price ?? null,
      durationMinutes: row.durationMinutes ?? null,
    })),
    barberOverrides: (s.barberOverrides ?? []).map((row) => ({
      barberId: extractRelationshipId(row.barber),
      price: row.price ?? null,
      durationMinutes: row.durationMinutes ?? null,
    })),
    barberIds: (s.barbers ?? [])
      .map((b) => extractRelationshipId(b))
      .filter((id): id is number => id !== null),
  }))

  const barberOptions: BookingBarberOption[] = barbers.map((b) => ({
    id: b.id,
    name: b.name,
    grade: resolveBarberGradeInfo(b.grade as number | { id: number; name: string } | null),
    bio: b.bio ?? null,
    photoUrl: getMediaUrl(b.photo),
  }))

  const botUsername = process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME?.trim() || null

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
      <div className="mb-10">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C8A26A]">
          Візит до барбершопу
        </p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[#F5F5F7] sm:text-4xl">
          Онлайн-запис
        </h1>
      </div>

      {!bookingEnabled ? (
        <div className="rounded-sm border border-white/10 bg-[#141418] p-8">
          <h2 className="text-xl font-bold text-[#F5F5F7]">
            Онлайн-запис тимчасово вимкнено
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-zinc-400">
            Будь ласка, зателефонуйте нам, щоб підібрати зручний час візиту.
          </p>
          {settings.phone && (
            <a
              href={`tel:${settings.phone.replace(/[^\d+]/g, '')}`}
              className="mt-6 inline-flex items-center justify-center rounded-sm bg-[#C8A26A] px-6 py-3 text-sm font-semibold text-[#0B0B0D] transition-colors hover:bg-[#D8B580]"
            >
              {settings.phone}
            </a>
          )}
          <div className="mt-6">
            <Link href="/" className="text-xs uppercase tracking-wider text-zinc-400 hover:text-[#F5F5F7]">
              ← Повернутися на головну
            </Link>
          </div>
        </div>
      ) : (
        <BookingFlow
          services={serviceOptions}
          barbers={barberOptions}
          initialBarberId={initialBarberId}
          dateOptions={buildKyivDateOptions(15)}
          botUsername={botUsername}
        />
      )}
    </div>
  )
}
