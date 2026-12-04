import { RichText } from '@payloadcms/richtext-lexical/react'
import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { AddToCartButton } from '@/components/AddToCartButton'
import {
  formatPriceUah,
  getMediaUrl,
  getProductBySlug,
  getSiteSettings,
  getSiteUrl,
  PRODUCT_CATEGORY_LABELS,
} from '@/lib/storefront'

export const dynamic = 'force-dynamic'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const [settings, product] = await Promise.all([getSiteSettings(), getProductBySlug(slug)])

  if (!settings.showCatalog || !product) {
    return { title: 'Товар не знайдено' }
  }

  const title = product.seo?.metaTitle || product.title
  const description =
    product.seo?.metaDescription ||
    `${product.title} (${PRODUCT_CATEGORY_LABELS[product.category]}) — ${formatPriceUah(product.price)} у Baloo Barbers.`

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: 'website',
      locale: 'uk_UA',
    },
  }
}

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const [settings, product] = await Promise.all([getSiteSettings(), getProductBySlug(slug)])

  if (!settings.showCatalog || !product) {
    notFound()
  }

  const stockQuantity = Math.max(0, product.stockQuantity ?? 0)
  const inStock = product.inStock !== false && stockQuantity > 0
  const images = (product.images ?? [])
    .map((row) => {
      const url = getMediaUrl(row.image)
      if (!url) return null
      const alt =
        row.image && typeof row.image === 'object' && row.image.alt ? row.image.alt : product.title
      return { url, alt }
    })
    .filter((img): img is { url: string; alt: string } => img !== null)

  const siteUrl = getSiteUrl()
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.title,
    category: PRODUCT_CATEGORY_LABELS[product.category],
    ...(images[0] ? { image: `${siteUrl}${images[0].url}` } : {}),
    offers: {
      '@type': 'Offer',
      price: product.price,
      priceCurrency: 'UAH',
      availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      url: `${siteUrl}/catalog/${product.slug}`,
    },
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
        <div className="mb-8">
          <Link
            href="/catalog"
            className="text-xs font-semibold uppercase tracking-wider text-zinc-400 transition-colors hover:text-[#C8A26A]"
          >
            ← До каталогу
          </Link>
        </div>

        <div className="grid gap-10 lg:grid-cols-2">
          {/* Images */}
          <div className="space-y-4">
            <div className="relative aspect-square w-full overflow-hidden rounded-sm border border-white/10 bg-[#141418]">
              {images[0] ? (
                <Image
                  src={images[0].url}
                  alt={images[0].alt}
                  fill
                  sizes="(max-width: 1024px) 100vw, 50vw"
                  className="object-cover"
                  priority
                />
              ) : (
                <div className="flex h-full items-center justify-center text-sm uppercase tracking-widest text-zinc-600">
                  BALOO CARE
                </div>
              )}
            </div>

            {images.length > 1 && (
              <div className="grid grid-cols-4 gap-3">
                {images.slice(1).map((img, i) => (
                  <div
                    key={i}
                    className="relative aspect-square overflow-hidden rounded-sm border border-white/10 bg-[#141418]"
                  >
                    <Image src={img.url} alt={img.alt} fill sizes="120px" className="object-cover" />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Info */}
          <div className="flex flex-col justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C8A26A]">
                  {PRODUCT_CATEGORY_LABELS[product.category]}
                </span>
                <span
                  className={`rounded-sm border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${
                    inStock
                      ? 'border-[#C8A26A]/50 text-[#C8A26A]'
                      : 'border-white/15 text-zinc-400'
                  }`}
                >
                  {inStock ? 'В наявності' : 'Немає в наявності'}
                </span>
              </div>

              <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-[#F5F5F7] sm:text-4xl">
                {product.title}
              </h1>

              <div className="mt-5 flex items-baseline gap-4 border-y border-white/10 py-4">
                <span className="text-2xl font-bold text-[#C8A26A]">
                  {formatPriceUah(product.price)}
                </span>
                {product.volume && (
                  <span className="text-sm text-zinc-400">Об&apos;єм: {product.volume}</span>
                )}
              </div>

              {product.description && (
                <div className="mt-6 space-y-3 text-sm leading-relaxed text-zinc-300 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-[#F5F5F7] [&_h3]:font-semibold [&_h3]:text-[#F5F5F7] [&_li]:ml-5 [&_li]:list-disc [&_p]:leading-relaxed">
                  <RichText data={product.description} />
                </div>
              )}
            </div>

            <div className="mt-8 space-y-4">
              <AddToCartButton
                product={{
                  id: product.id,
                  slug: product.slug,
                  title: product.title,
                  price: product.price,
                  volume: product.volume ?? null,
                  imageUrl: images[0]?.url ?? null,
                  stockQuantity,
                  inStock,
                }}
              />

              <div className="rounded-sm border border-white/10 bg-[#141418] p-6">
                <p className="text-sm font-semibold text-[#F5F5F7]">
                  Або замовте телефоном / в Instagram
                </p>
                <p className="mt-1.5 text-xs text-zinc-400">
                  Забирайте безпосередньо під час візиту або оформлюйте доставку Новою Поштою.
                </p>
                <div className="mt-4 flex flex-wrap gap-3">
                  {settings.phone && (
                    <a
                      href={`tel:${settings.phone.replace(/[^\d+]/g, '')}`}
                      className="inline-flex items-center justify-center rounded-sm border border-white/15 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-[#F5F5F7] transition-colors hover:border-[#C8A26A] hover:text-[#C8A26A]"
                    >
                      Зателефонувати
                    </a>
                  )}
                  {settings.instagramUrl && (
                    <a
                      href={settings.instagramUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center rounded-sm border border-white/15 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-[#F5F5F7] transition-colors hover:border-[#C8A26A] hover:text-[#C8A26A]"
                    >
                      Написати в Instagram
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
