'use client'

import Link from 'next/link'
import { useState } from 'react'

import { BalooMark } from './BalooMark'
import { useCart } from './CartProvider'

type SiteHeaderProps = {
  showCatalog: boolean
  showCourses: boolean
  bookingEnabled: boolean
}

export function SiteHeader({ showCatalog, showCourses, bookingEnabled }: SiteHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const { totalItems, openCart } = useCart()

  const navLinks = [
    { href: '/#services', label: 'Послуги' },
    { href: '/#barbers', label: 'Майстри' },
    { href: '/#contacts', label: 'Контакти' },
    ...(showCatalog ? [{ href: '/catalog', label: 'Каталог' }] : []),
    ...(showCourses ? [{ href: '/courses', label: 'Курси' }] : []),
  ]

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[#0B0B0D]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link
          href="/"
          aria-label="Baloo Barbers"
          className="inline-flex items-center gap-[2px] text-lg font-extrabold leading-none tracking-[0.18em] text-[#F5F5F7] transition-colors hover:text-[#C8A26A]"
        >
          <BalooMark width={21} height={21} className="shrink-0 -translate-y-[0.5px] text-[#C8A26A]" />
          <span>ALOO</span>
        </Link>

        <nav className="hidden items-center gap-7 md:flex" aria-label="Головна навігація">
          {navLinks.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="text-sm font-medium text-zinc-400 transition-colors hover:text-[#F5F5F7]"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-3">
          {showCatalog && (
            <button
              type="button"
              onClick={openCart}
              aria-label={`Кошик (${totalItems})`}
              className="relative inline-flex h-9 items-center gap-1.5 rounded-sm border border-white/15 px-3 text-xs font-semibold text-[#F5F5F7] transition-colors hover:border-[#C8A26A] hover:text-[#C8A26A]"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M6 7h12l-1 13H7L6 7z" />
                <path d="M9 7V5a3 3 0 016 0v2" />
              </svg>
              <span className="hidden sm:inline">Кошик</span>
              {totalItems > 0 && (
                <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-[#C8A26A] px-1.5 py-0.5 text-[10px] font-extrabold text-[#0B0B0D] tabular-nums">
                  {totalItems}
                </span>
              )}
            </button>
          )}
          {bookingEnabled && (
            <Link
              href="/booking"
              className="inline-flex items-center justify-center rounded-sm bg-[#C8A26A] px-4 py-2 text-xs font-semibold uppercase tracking-wider text-[#0B0B0D] transition-colors hover:bg-[#D8B580]"
            >
              Записатися
            </Link>
          )}

          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-sm border border-white/15 text-zinc-300 transition-colors hover:border-[#C8A26A] hover:text-[#F5F5F7] md:hidden"
            aria-expanded={menuOpen}
            aria-label={menuOpen ? 'Закрити меню' : 'Відкрити меню'}
          >
            {menuOpen ? (
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
                <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
              </svg>
            ) : (
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
                <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {menuOpen && (
        <nav
          className="border-t border-white/10 bg-[#0B0B0D] px-4 py-4 md:hidden"
          aria-label="Мобільна навігація"
        >
          <div className="flex flex-col gap-3">
            {navLinks.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                className="py-1.5 text-sm font-medium text-zinc-300 transition-colors hover:text-[#C8A26A]"
              >
                {item.label}
              </Link>
            ))}
          </div>
        </nav>
      )}
    </header>
  )
}
