import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'

import { formatServicePriceRange, resolveBarberGradeInfo } from '@/lib/pricing'
import {
  getActiveBarbers,
  getActiveServices,
  getInitials,
  getMediaUrl,
  getSiteSettings,
  getSiteUrl,
} from '@/lib/storefront'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  const title = settings.defaultSeo?.metaTitle || 'Baloo Barbers — Чоловічий барбершоп'
  const description =
    settings.defaultSeo?.metaDescription ||
    'Точні чоловічі стрижки, догляд за бородою та авторська атмосфера. Онлайн-запис до майстрів Baloo Barbers.'

  return {
    title: {
      absolute: title,
    },
    description,
    openGraph: {
      title,
      description,
      type: 'website',
      locale: 'uk_UA',
    },
  }
}

export default async function HomePage() {
  const [settings, services, barbers] = await Promise.all([
    getSiteSettings(),
    getActiveServices(),
    getActiveBarbers(),
  ])

  const bookingEnabled = settings.bookingEnabled !== false
  const showCatalog = Boolean(settings.showCatalog)
  const showCourses = Boolean(settings.showCourses)
  const heroImageUrl = getMediaUrl(settings.heroImage) ?? '/images/hero-bg.webp'
  const siteUrl = getSiteUrl()

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'HairSalon',
    name: 'Baloo Barbers',
    url: siteUrl,
    ...(settings.phone ? { telephone: settings.phone } : {}),
    ...(settings.address
      ? {
          address: {
            '@type': 'PostalAddress',
            streetAddress: settings.address,
            addressCountry: 'UA',
          },
        }
      : {}),
    ...(settings.instagramUrl ? { sameAs: [settings.instagramUrl] } : {}),
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      {/* Hero */}
      <section className="relative flex min-h-[500px] items-center overflow-hidden border-b border-white/10 bg-[#0B0B0D] lg:min-h-[580px]">
        <div className="pointer-events-none absolute inset-y-0 right-0 w-full max-w-[1280px]">
          <Image
            src={heroImageUrl}
            alt="Baloo Barbers"
            fill
            priority
            sizes="(max-width: 1280px) 100vw, 1280px"
            className="object-cover object-center"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(90deg, #0B0B0D 0%, rgba(11,11,13,0.88) 28%, rgba(11,11,13,0.52) 58%, rgba(11,11,13,0.22) 100%)',
            }}
          />
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-[#0B0B0D] to-transparent"
          />
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#0B0B0D] to-transparent"
          />
        </div>
        <div className="relative mx-auto w-full max-w-6xl px-4 py-20 sm:px-6 sm:py-28">
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.26em] text-[#C8A26A]">
            Чоловічий барбершоп
          </p>
          <h1 className="max-w-3xl text-4xl font-extrabold tracking-tight text-[#F5F5F7] sm:text-6xl sm:leading-[1.05]">
            Baloo Barbers
          </h1>
          <p className="mt-6 max-w-xl text-base leading-relaxed text-zinc-300 sm:text-lg">
            Сучасні чоловічі стрижки, оформлення бороди та підбір професійного догляду від майстрів,
            які цінують ваш час.
          </p>

          <div className="mt-10 flex flex-wrap items-center gap-4">
            {bookingEnabled && (
              <Link
                href="/booking"
                className="inline-flex items-center justify-center rounded-sm bg-[#C8A26A] px-7 py-3.5 text-sm font-semibold uppercase tracking-wider text-[#0B0B0D] transition-colors hover:bg-[#D8B580]"
              >
                Записатися онлайн
              </Link>
            )}
            <a
              href="#services"
              className="inline-flex items-center justify-center rounded-sm border border-white/15 px-7 py-3.5 text-sm font-semibold uppercase tracking-wider text-[#F5F5F7] transition-colors hover:border-[#C8A26A] hover:text-[#C8A26A]"
            >
              Переглянути прайс
            </a>
          </div>
        </div>
      </section>

      {/* Services & Price List */}
      <section id="services" className="border-b border-white/10 bg-[#0B0B0D] py-16 sm:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mb-10 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C8A26A]">
                Прайс-лист
              </p>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#F5F5F7] sm:text-4xl">
                Послуги та ціни
              </h2>
            </div>
            {bookingEnabled && (
              <Link
                href="/booking"
                className="text-sm font-medium text-[#C8A26A] transition-colors hover:text-[#D8B580]"
              >
                Обрати час запису →
              </Link>
            )}
          </div>

          {services.length === 0 ? (
            <div className="rounded-sm border border-white/10 bg-[#141418] p-8 text-sm text-zinc-400">
              Список послуг незабаром з&apos;явиться.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {services.map((service) => (
                <div
                  key={service.id}
                  className="flex items-center justify-between gap-4 rounded-sm border border-white/10 bg-[#141418] p-5 transition-colors hover:border-[#C8A26A]/50"
                >
                  <div>
                    <h3 className="text-base font-semibold text-[#F5F5F7]">{service.title}</h3>
                    <p className="mt-1 text-xs uppercase tracking-wider text-zinc-400">
                      {service.durationMinutes} хв
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <span className="text-lg font-bold text-[#C8A26A]">
                      {formatServicePriceRange(service, barbers)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Barbers */}
      <section id="barbers" className="border-b border-white/10 bg-[#0B0B0D] py-16 sm:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mb-10">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C8A26A]">
              Команда
            </p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#F5F5F7] sm:text-4xl">
              Наші майстри
            </h2>
          </div>

          {barbers.length === 0 ? (
            <div className="rounded-sm border border-white/10 bg-[#141418] p-8 text-sm text-zinc-400">
              Інформація про майстрів оновлюється.
            </div>
          ) : (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {barbers.map((barber) => {
                const photoUrl = getMediaUrl(barber.photo)
                return (
                  <article
                    key={barber.id}
                    className="flex flex-col justify-between rounded-sm border border-white/10 bg-[#141418] p-6 transition-colors hover:border-[#C8A26A]/50"
                  >
                    <div>
                      <div className="mb-5 flex items-center gap-4">
                        {photoUrl ? (
                          <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-full border border-[#C8A26A]/40">
                            <Image
                              src={photoUrl}
                              alt={barber.name}
                              fill
                              sizes="64px"
                              className="object-cover"
                            />
                          </div>
                        ) : (
                          <div
                            aria-hidden="true"
                            className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border border-[#C8A26A]/40 bg-[#0B0B0D] text-lg font-bold tracking-wider text-[#C8A26A]"
                          >
                            {getInitials(barber.name)}
                          </div>
                        )}
                        <div>
                          <h3 className="text-lg font-bold text-[#F5F5F7]">{barber.name}</h3>
                          {(() => {
                            const gradeInfo = resolveBarberGradeInfo(
                              barber.grade as number | { id: number; name: string } | null,
                            )
                            return gradeInfo ? (
                              <span className="mt-1 inline-block rounded-sm border border-[#C8A26A]/40 bg-[#0B0B0D] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-[#C8A26A]">
                                {gradeInfo.name}
                              </span>
                            ) : null
                          })()}
                        </div>
                      </div>

                      {barber.bio && (
                        <p className="text-sm leading-relaxed text-zinc-400">{barber.bio}</p>
                      )}
                    </div>

                    {bookingEnabled && (
                      <div className="mt-6 border-t border-white/10 pt-4">
                        <Link
                          href={`/booking?barberId=${barber.id}`}
                          className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#C8A26A] transition-colors hover:text-[#D8B580]"
                        >
                          Записатися до майстра
                          <span aria-hidden="true">→</span>
                        </Link>
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </div>
      </section>

      {/* Conditional Highlights: Catalog & Courses */}
      {(showCatalog || showCourses) && (
        <section className="bg-[#0B0B0D] py-16 sm:py-20">
          <div className="mx-auto grid max-w-6xl gap-6 px-4 sm:px-6 md:grid-cols-2">
            {showCatalog && (
              <div className="flex flex-col justify-between rounded-sm border border-white/10 bg-[#141418] p-8">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C8A26A]">
                    Догляд вдома
                  </p>
                  <h2 className="mt-2 text-2xl font-bold text-[#F5F5F7]">Каталог косметики</h2>
                  <p className="mt-3 text-sm leading-relaxed text-zinc-400">
                    Професійні засоби для укладання волосся, догляду за бородою та шкірою, якими
                    працюють наші барбери.
                  </p>
                </div>
                <div className="mt-6">
                  <Link
                    href="/catalog"
                    className="inline-flex items-center justify-center rounded-sm border border-[#C8A26A]/60 px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-[#C8A26A] transition-colors hover:bg-[#C8A26A] hover:text-[#0B0B0D]"
                  >
                    Відкрити каталог
                  </Link>
                </div>
              </div>
            )}

            {showCourses && (
              <div className="flex flex-col justify-between rounded-sm border border-white/10 bg-[#141418] p-8">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C8A26A]">
                    Навчання
                  </p>
                  <h2 className="mt-2 text-2xl font-bold text-[#F5F5F7]">Курси барберингу</h2>
                  <p className="mt-3 text-sm leading-relaxed text-zinc-400">
                    Практичні програми для початківців та підвищення кваліфікації від команди Baloo
                    Barbers.
                  </p>
                </div>
                <div className="mt-6">
                  <Link
                    href="/courses"
                    className="inline-flex items-center justify-center rounded-sm border border-[#C8A26A]/60 px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-[#C8A26A] transition-colors hover:bg-[#C8A26A] hover:text-[#0B0B0D]"
                  >
                    Детальніше про курси
                  </Link>
                </div>
              </div>
            )}
          </div>
        </section>
      )}
    </>
  )
}
