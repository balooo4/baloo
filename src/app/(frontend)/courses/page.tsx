import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { getSiteSettings } from '@/lib/storefront'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Курси барберингу',
  description:
    'Практичні курси барберингу з нуля та підвищення кваліфікації від майстрів Baloo Barbers.',
}

export default async function CoursesPage() {
  const settings = await getSiteSettings()
  if (!settings.showCourses) {
    notFound()
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6 sm:py-24">
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C8A26A]">
        Baloo Academy
      </p>
      <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-[#F5F5F7] sm:text-5xl">
        Курси барберингу
      </h1>
      <p className="mt-5 max-w-2xl text-base leading-relaxed text-zinc-400">
        Готуємо запуск авторської програми навчання: постановка руки, робота з машинкою та ножицями,
        моделювання бороди та сервіс у барбершопі.
      </p>

      <div className="mt-10 grid gap-4 sm:grid-cols-3">
        {[
          { title: 'Базовий курс', desc: 'Для тих, хто хоче опанувати професію з нуля.' },
          { title: 'Підвищення', desc: 'Точні форми, фейди та швидкість роботи.' },
          { title: 'Практика', desc: 'Відпрацювання на моделях під наглядом майстрів.' },
        ].map((item) => (
          <div key={item.title} className="rounded-sm border border-white/10 bg-[#141418] p-6">
            <h2 className="text-base font-bold text-[#F5F5F7]">{item.title}</h2>
            <p className="mt-2 text-sm text-zinc-400">{item.desc}</p>
          </div>
        ))}
      </div>

      <div className="mt-10 flex flex-wrap items-center gap-4 rounded-sm border border-white/10 bg-[#141418] p-6">
        <p className="text-sm text-zinc-300">
          Щоб дізнатися дату наступного набору, зв&apos;яжіться з нами напряму.
        </p>
        <div className="flex flex-wrap gap-3">
          {settings.phone && (
            <a
              href={`tel:${settings.phone.replace(/[^\d+]/g, '')}`}
              className="rounded-sm bg-[#C8A26A] px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-[#0B0B0D] transition-colors hover:bg-[#D8B580]"
            >
              {settings.phone}
            </a>
          )}
          <Link
            href="/"
            className="rounded-sm border border-white/15 px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-[#F5F5F7] transition-colors hover:border-[#C8A26A]"
          >
            На головну
          </Link>
        </div>
      </div>
    </div>
  )
}
