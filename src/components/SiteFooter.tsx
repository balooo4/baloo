import Link from 'next/link'

import type { SiteSetting } from '@/payload-types'

type SiteFooterProps = {
  settings: SiteSetting
}

export function SiteFooter({ settings }: SiteFooterProps) {
  const showCatalog = Boolean(settings.showCatalog)
  const showCourses = Boolean(settings.showCourses)
  const bookingEnabled = settings.bookingEnabled !== false

  return (
    <footer id="contacts" className="border-t border-white/10 bg-[#0B0B0D] text-zinc-400">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-3">
        <div className="space-y-3">
          <p className="text-base font-extrabold tracking-[0.22em] text-[#F5F5F7]">BALOO</p>
          <p className="max-w-xs text-sm leading-relaxed text-zinc-400">
            Чоловічий барбершоп із характером. Точні стрижки, догляд за бородою та атмосфера без
            зайвого шуму.
          </p>
        </div>

        <div className="space-y-3 text-sm">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#C8A26A]">Контакти</p>
          <ul className="space-y-2">
            {settings.address && <li className="text-[#F5F5F7]">{settings.address}</li>}
            {settings.phone && (
              <li>
                <a
                  href={`tel:${settings.phone.replace(/[^\d+]/g, '')}`}
                  className="text-[#F5F5F7] transition-colors hover:text-[#C8A26A]"
                >
                  {settings.phone}
                </a>
              </li>
            )}
            {settings.workingHours && (
              <li className="text-zinc-400">{settings.workingHours}</li>
            )}
            {settings.instagramUrl && (
              <li>
                <a
                  href={settings.instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-[#C8A26A] transition-colors hover:text-[#D8B580]"
                >
                  Instagram
                  <span aria-hidden="true">↗</span>
                </a>
              </li>
            )}
          </ul>
        </div>

        <div className="space-y-3 text-sm">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#C8A26A]">Навігація</p>
          <ul className="space-y-2">
            <li>
              <Link href="/#services" className="transition-colors hover:text-[#F5F5F7]">
                Послуги та ціни
              </Link>
            </li>
            <li>
              <Link href="/#barbers" className="transition-colors hover:text-[#F5F5F7]">
                Наші майстри
              </Link>
            </li>
            {bookingEnabled && (
              <li>
                <Link href="/booking" className="transition-colors hover:text-[#F5F5F7]">
                  Онлайн-запис
                </Link>
              </li>
            )}
            {showCatalog && (
              <li>
                <Link href="/catalog" className="transition-colors hover:text-[#F5F5F7]">
                  Каталог косметики
                </Link>
              </li>
            )}
            {showCourses && (
              <li>
                <Link href="/courses" className="transition-colors hover:text-[#F5F5F7]">
                  Курси барберингу
                </Link>
              </li>
            )}
          </ul>
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-2 px-4 py-5 text-xs text-zinc-500 sm:flex-row sm:items-center sm:px-6">
          <p>© {new Date().getFullYear()} Baloo Barbers. Усі права захищено.</p>
          <p>Години роботи вказано за київським часом (Europe/Kyiv).</p>
        </div>
      </div>
    </footer>
  )
}
