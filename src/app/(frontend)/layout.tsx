import type { Metadata } from 'next'
import { Manrope } from 'next/font/google'
import React from 'react'

import { CartProvider } from '@/components/CartProvider'
import { SiteFooter } from '@/components/SiteFooter'
import { SiteHeader } from '@/components/SiteHeader'
import { getSiteSettings, getSiteUrl } from '@/lib/storefront'

import './globals.css'

export const dynamic = 'force-dynamic'

const manrope = Manrope({
  subsets: ['latin', 'cyrillic'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
})

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  const description =
    settings.defaultSeo?.metaDescription ||
    'Чоловічі стрижки, моделювання бороди та професійний догляд у Baloo Barbers. Зручний онлайн-запис.'

  return {
    metadataBase: new URL(getSiteUrl()),
    title: {
      default: 'Baloo Barbers',
      template: '%s — Baloo Barbers',
    },
    description,
  }
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const settings = await getSiteSettings()

  return (
    <html lang="uk" className={manrope.className}>
      <body className="flex min-h-screen flex-col bg-[#0B0B0D] text-[#F5F5F7] antialiased">
        <CartProvider>
          <SiteHeader
            showCatalog={Boolean(settings.showCatalog)}
            showCourses={Boolean(settings.showCourses)}
            bookingEnabled={settings.bookingEnabled !== false}
          />
          <main className="flex-1">{children}</main>
          <SiteFooter settings={settings} />
        </CartProvider>
      </body>
    </html>
  )
}
