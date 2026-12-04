'use client'

import { useState } from 'react'

import { useCart } from './CartProvider'

type AddToCartButtonProps = {
  product: {
    id: number
    slug: string
    title: string
    price: number
    volume: string | null
    imageUrl: string | null
    stockQuantity: number
    inStock: boolean
  }
}

export function AddToCartButton({ product }: AddToCartButtonProps) {
  const { items, addItem, openCart } = useCart()
  const [qty, setQty] = useState(1)

  const inStock = product.inStock && product.stockQuantity > 0
  const existingInCart = items.find((i) => i.productId === product.id)?.quantity ?? 0
  const remainingAvailable = Math.max(0, product.stockQuantity - existingInCart)

  const handleAdd = () => {
    if (!inStock || remainingAvailable <= 0) {
      openCart()
      return
    }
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
      Math.min(qty, remainingAvailable),
    )
    openCart()
  }

  if (!inStock) {
    return (
      <button
        type="button"
        disabled
        className="w-full cursor-not-allowed rounded-sm border border-white/10 bg-white/5 px-5 py-3 text-xs font-semibold uppercase tracking-wider text-zinc-500"
      >
        Немає в наявності
      </button>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="inline-flex items-center rounded-sm border border-white/15 bg-[#0B0B0D]">
        <button
          type="button"
          onClick={() => setQty((q) => Math.max(1, q - 1))}
          className="px-3 py-2.5 text-sm font-bold text-zinc-300 hover:text-[#C8A26A]"
          aria-label="Зменшити кількість"
        >
          −
        </button>
        <span className="min-w-8 text-center text-sm font-semibold tabular-nums">{qty}</span>
        <button
          type="button"
          disabled={qty >= Math.max(1, remainingAvailable)}
          onClick={() => setQty((q) => Math.min(Math.max(1, remainingAvailable), q + 1))}
          className="px-3 py-2.5 text-sm font-bold text-zinc-300 hover:text-[#C8A26A] disabled:opacity-40"
          aria-label="Збільшити кількість"
        >
          +
        </button>
      </div>

      <button
        type="button"
        onClick={handleAdd}
        className="flex-1 rounded-sm bg-[#C8A26A] px-5 py-3 text-xs font-bold uppercase tracking-wider text-[#0B0B0D] transition-colors hover:bg-[#D8B580]"
      >
        {remainingAvailable <= 0 ? 'Максимум у кошику · Відкрити' : 'Додати в кошик'}
      </button>
    </div>
  )
}
