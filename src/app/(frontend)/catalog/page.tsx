import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { CatalogGrid, type CatalogCardItem } from '@/components/CatalogGrid'
import {
  getCatalogProducts,
  getMediaUrl,
  getSiteSettings,
  PRODUCT_CATEGORY_LABELS,
} from '@/lib/storefront'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  return {
    title: 'Каталог косметики',
    description:
      settings.defaultSeo?.metaDescription ||
      'Чоловіча косметика для волосся, бороди, стайлінгу та щоденного догляду в Baloo Barbers.',
  }
}

export default async function CatalogPage() {
  const settings = await getSiteSettings()
  if (!settings.showCatalog) {
    notFound()
  }

  const products = await getCatalogProducts()

  const items: CatalogCardItem[] = products.map((product) => {
    const firstImage = product.images?.[0]?.image
    const imageUrl = getMediaUrl(firstImage)
    const imageAlt =
      firstImage && typeof firstImage === 'object' && firstImage.alt
        ? firstImage.alt
        : product.title

    return {
      id: product.id,
      slug: product.slug,
      title: product.title,
      category: product.category,
      categoryLabel: PRODUCT_CATEGORY_LABELS[product.category],
      price: product.price,
      volume: product.volume ?? null,
      stockQuantity: Math.max(0, product.stockQuantity ?? 0),
      inStock: product.inStock !== false && (product.stockQuantity ?? 0) > 0,
      imageUrl,
      imageAlt,
    }
  })

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
      <div className="mb-10">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C8A26A]">
          Вітрина барбершопу
        </p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[#F5F5F7] sm:text-4xl">
          Каталог косметики
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-zinc-400">
          Засоби, перевірені нашими майстрами в щоденній роботі. Наявність оновлюється напряму з
          барбершопу.
        </p>
      </div>

      <CatalogGrid products={items} />
    </div>
  )
}
