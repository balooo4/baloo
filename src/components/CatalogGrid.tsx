'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useMemo, useState } from 'react'

import { useCart } from './CartProvider'

export type CatalogCardItem = {
  id: number
  slug: string
  title: string
  category: 'hair' | 'beard' | 'styling' | 'care'
  categoryLabel: string
  price: number
  volume: string | null
  stockQuantity: number
  inStock: boolean
  imageUrl: string | null
  imageAlt: string
}

const FILTER_TABS: Array<{ key: 'all' | CatalogCardItem['category']; label: string }> = [
  { key: 'all', label: 'Всі' },
  { key: 'hair', label: 'Волосся' },
  { key: 'beard', label: 'Борода' },
  { key: 'styling', label: 'Стайлінг' },
  { key: 'care', label: 'Догляд' },
]

function formatPrice(price: number): string {
  return `${new Intl.NumberFormat('uk-UA').format(price)} грн`
}

export function CatalogGrid({ products }: { products: CatalogCardItem[] }) {
  const [activeCategory, setActiveCategory] = useState<'all' | CatalogCardItem['category']>('all')
  const { items: cartItems, totalItems, addItem, openCart } = useCart()

  const filtered = useMemo(() => {
    if (activeCategory === 'all') return products
    return products.filter((p) => p.category === activeCategory)
  }, [products, activeCategory])

  return (
    <div>
      <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Категорії товарів">
          {FILTER_TABS.map((tab) => {
            const active = tab.key === activeCategory
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveCategory(tab.key)}
                className={`rounded-sm border px-4 py-2 text-xs font-semibold uppercase tracking-wider transition-colors ${
                  active
                    ? 'border-[#C8A26A] bg-[#C8A26A] text-[#0B0B0D]'
                    : 'border-white/15 bg-[#141418] text-zinc-300 hover:border-[#C8A26A]'
                }`}
              >
                {tab.label}
              </button>
            )
          })}
        </div>

        <button
          type="button"
          onClick={openCart}
          className="inline-flex items-center gap-2 rounded-sm border border-[#C8A26A]/50 bg-[#141418] px-4 py-2 text-xs font-semibold uppercase tracking-wider text-[#E6C994] transition-colors hover:bg-[#C8A26A] hover:text-[#0B0B0D]"
        >
          <span>Кошик</span>
          <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-[#C8A26A] px-1.5 py-0.5 text-[10px] font-extrabold text-[#0B0B0D] tabular-nums">
            {totalItems}
          </span>
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-sm border border-white/10 bg-[#141418] p-8 text-sm text-zinc-400">
          У цій категорії поки немає товарів.
        </div>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((product) => {
            const available = product.inStock && product.stockQuantity > 0
            const inCartQty = cartItems.find((i) => i.productId === product.id)?.quantity ?? 0
            const canAddMore = available && inCartQty < product.stockQuantity

            return (
              <div
                key={product.id}
                className="group flex flex-col justify-between overflow-hidden rounded-sm border border-white/10 bg-[#141418] transition-colors hover:border-[#C8A26A]/60"
              >
                <Link href={`/catalog/${product.slug}`} className="block">
                  <div className="relative aspect-[4/3] w-full bg-[#0B0B0D]">
                    {product.imageUrl ? (
                      <Image
                        src={product.imageUrl}
                        alt={product.imageAlt}
                        fill
                        sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                        className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-xs uppercase tracking-widest text-zinc-600">
                        BALOO CARE
                      </div>
                    )}
                    <span
                      className={`absolute top-3 right-3 rounded-sm px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider ${
                        available
                          ? 'border border-[#C8A26A]/40 bg-[#0B0B0D]/85 text-[#C8A26A]'
                          : 'border border-white/15 bg-[#0B0B0D]/85 text-zinc-400'
                      }`}
                    >
                      {available ? 'В наявності' : 'Немає в наявності'}
                    </span>
                  </div>

                  <div className="p-5">
                    <p className="text-[11px] font-semibold uppercase tracking-widest text-zinc-500">
                      {product.categoryLabel}
                    </p>
                    <h2 className="mt-1.5 text-lg font-bold text-[#F5F5F7] group-hover:text-[#C8A26A]">
                      {product.title}
                    </h2>
                  </div>
                </Link>

                <div className="flex items-center justify-between gap-3 border-t border-white/10 px-5 py-4">
                  <div>
                    <div className="text-base font-bold text-[#C8A26A]">
                      {formatPrice(product.price)}
                    </div>
                    {product.volume && (
                      <div className="text-[11px] text-zinc-400">{product.volume}</div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={!available}
                    onClick={() => {
                      if (!available) return
                      if (canAddMore) {
                        addItem(
                          {
                            productId: product.id,
                            slug: product.slug,
                            title: product.title,
                            price: product.price,
                            volume: product.volume,
                            imageUrl: product.imageUrl,
                            stockQuantity: product.stockQuantity,
                          },
                          1,
                        )
                      }
                      openCart()
                    }}
                    className={`rounded-sm px-3.5 py-2 text-[11px] font-bold uppercase tracking-wider transition-colors ${
                      available
                        ? 'bg-[#C8A26A] text-[#0B0B0D] hover:bg-[#D8B580]'
                        : 'cursor-not-allowed border border-white/10 bg-white/5 text-zinc-500'
                    }`}
                  >
                    {!available
                      ? 'Немає в наявності'
                      : inCartQty > 0
                        ? `У кошику (${inCartQty})`
                        : 'Додати в кошик'}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
