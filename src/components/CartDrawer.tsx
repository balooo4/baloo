'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useState } from 'react'

import { useCart } from './CartProvider'

type ConfirmationState = {
  orderNumber: string
  totalAmount: number
  deliveryType: 'pickup' | 'nova_poshta'
  deliveryAddress: string
}

function formatPrice(value: number): string {
  return `${new Intl.NumberFormat('uk-UA').format(value)} грн`
}

export function CartDrawer() {
  const { items, totalItems, totalAmount, isOpen, closeCart, updateQuantity, removeItem, clearCart } =
    useCart()

  const [deliveryType, setDeliveryType] = useState<'pickup' | 'nova_poshta'>('pickup')
  const [deliveryAddress, setDeliveryAddress] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [comment, setComment] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmation, setConfirmation] = useState<ConfirmationState | null>(null)

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeCart()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, closeCart])

  if (!isOpen) return null

  const handleClose = () => {
    setError(null)
    setConfirmation(null)
    closeCart()
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (items.length === 0) return

    setSubmitting(true)
    setError(null)

    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
          customerName,
          customerPhone,
          deliveryType,
          deliveryAddress: deliveryType === 'nova_poshta' ? deliveryAddress : undefined,
          comment: comment || undefined,
        }),
      })

      const data = (await res.json().catch(() => ({}))) as {
        error?: string
        orderNumber?: string
        totalAmount?: number
      }

      if (!res.ok) {
        setError(data.error || 'Не вдалося оформити замовлення.')
        return
      }

      setConfirmation({
        orderNumber: data.orderNumber || 'BALOO',
        totalAmount: typeof data.totalAmount === 'number' ? data.totalAmount : totalAmount,
        deliveryType,
        deliveryAddress,
      })
      clearCart()
      setComment('')
    } catch {
      setError("Помилка з'єднання. Перевірте інтернет і спробуйте ще раз.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Кошик замовлення"
      onClick={handleClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-white/10 bg-[#141418] text-[#F5F5F7] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div>
            <h2 className="text-lg font-bold">Кошик</h2>
            {!confirmation && (
              <p className="text-xs text-zinc-400">
                {totalItems > 0 ? `Обрано товарів: ${totalItems}` : 'Поки що порожній'}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Закрити кошик"
            className="inline-flex h-8 w-8 items-center justify-center rounded-sm border border-white/15 text-zinc-400 transition-colors hover:border-[#C8A26A] hover:text-[#F5F5F7]"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          {confirmation ? (
            <div className="rounded-sm border border-[#C8A26A]/40 bg-[#0B0B0D] p-6 text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#C8A26A]/15 text-xl text-[#C8A26A]">
                ✓
              </div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C8A26A]">
                Замовлення прийнято
              </p>
              <h3 className="mt-2 text-2xl font-extrabold text-[#F5F5F7]">
                {confirmation.orderNumber}
              </h3>
              <p className="mt-3 text-sm text-zinc-300">
                Сума до сплати:{' '}
                <span className="font-bold text-[#C8A26A]">
                  {formatPrice(confirmation.totalAmount)}
                </span>
              </p>
              <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                {confirmation.deliveryType === 'nova_poshta'
                  ? `Доставка Новою Поштою: ${confirmation.deliveryAddress}. Ми зв'яжемося з вами для підтвердження відправлення.`
                  : "Самовивіз у барбершопі Baloo Barbers. Ми зв'яжемося з вами, коли замовлення буде готове до видачі."}
              </p>
              <button
                type="button"
                onClick={handleClose}
                className="mt-6 w-full rounded-sm bg-[#C8A26A] px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-[#0B0B0D] transition-colors hover:bg-[#D8B580]"
              >
                Повернутися до каталогу
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <p className="text-sm text-zinc-400">Ваш кошик порожній.</p>
              <Link
                href="/catalog"
                onClick={handleClose}
                className="mt-4 inline-flex items-center justify-center rounded-sm border border-[#C8A26A]/50 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-[#C8A26A] transition-colors hover:bg-[#C8A26A] hover:text-[#0B0B0D]"
              >
                Перейти до каталогу
              </Link>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="space-y-3">
                {items.map((item) => (
                  <div
                    key={item.productId}
                    className="flex gap-3 rounded-sm border border-white/10 bg-[#0B0B0D] p-3"
                  >
                    <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-sm bg-[#141418]">
                      {item.imageUrl ? (
                        <Image
                          src={item.imageUrl}
                          alt={item.title}
                          fill
                          sizes="64px"
                          className="object-cover"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-[10px] text-zinc-600">
                          BALOO
                        </div>
                      )}
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col justify-between">
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          href={`/catalog/${item.slug}`}
                          onClick={handleClose}
                          className="truncate text-sm font-semibold text-[#F5F5F7] hover:text-[#C8A26A]"
                        >
                          {item.title}
                        </Link>
                        <button
                          type="button"
                          onClick={() => removeItem(item.productId)}
                          aria-label={`Видалити ${item.title}`}
                          className="text-xs text-zinc-500 hover:text-rose-400"
                        >
                          ✕
                        </button>
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <div className="inline-flex items-center rounded-sm border border-white/15 bg-[#141418]">
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.productId, item.quantity - 1)}
                            className="px-2.5 py-1 text-xs font-bold text-zinc-300 hover:text-[#C8A26A]"
                            aria-label="Зменшити кількість"
                          >
                            −
                          </button>
                          <span className="min-w-7 text-center text-xs font-semibold tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            disabled={item.quantity >= item.stockQuantity}
                            onClick={() => updateQuantity(item.productId, item.quantity + 1)}
                            className="px-2.5 py-1 text-xs font-bold text-zinc-300 hover:text-[#C8A26A] disabled:opacity-40"
                            aria-label="Збільшити кількість"
                          >
                            +
                          </button>
                        </div>
                        <span className="text-sm font-bold text-[#C8A26A] tabular-nums">
                          {formatPrice(item.price * item.quantity)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between border-y border-white/10 py-3">
                <span className="text-sm text-zinc-400">Разом до сплати</span>
                <span className="text-lg font-extrabold text-[#C8A26A] tabular-nums">
                  {formatPrice(totalAmount)}
                </span>
              </div>

              <form id="checkout-form" onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Спосіб отримання
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDeliveryType('pickup')}
                      className={`rounded-sm border px-3 py-2 text-xs font-semibold transition-colors ${
                        deliveryType === 'pickup'
                          ? 'border-[#C8A26A] bg-[#C8A26A]/15 text-[#E6C994]'
                          : 'border-white/15 bg-[#0B0B0D] text-zinc-400 hover:border-white/30'
                      }`}
                    >
                      Самовивіз у барбершопі
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeliveryType('nova_poshta')}
                      className={`rounded-sm border px-3 py-2 text-xs font-semibold transition-colors ${
                        deliveryType === 'nova_poshta'
                          ? 'border-[#C8A26A] bg-[#C8A26A]/15 text-[#E6C994]'
                          : 'border-white/15 bg-[#0B0B0D] text-zinc-400 hover:border-white/30'
                      }`}
                    >
                      Нова Пошта
                    </button>
                  </div>
                </div>

                {deliveryType === 'nova_poshta' && (
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-zinc-300">
                      Місто та відділення Нової Пошти *
                    </label>
                    <input
                      type="text"
                      required
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder="м. Київ, відділення №12"
                      className="w-full rounded-sm border border-white/15 bg-[#0B0B0D] px-3 py-2 text-sm text-[#F5F5F7] placeholder:text-zinc-600 focus:border-[#C8A26A] focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-zinc-300">
                    Ім&apos;я отримувача *
                  </label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Як до вас звертатися"
                    className="w-full rounded-sm border border-white/15 bg-[#0B0B0D] px-3 py-2 text-sm text-[#F5F5F7] placeholder:text-zinc-600 focus:border-[#C8A26A] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-zinc-300">
                    Телефон *
                  </label>
                  <input
                    type="tel"
                    required
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="+380 67 123 45 67"
                    className="w-full rounded-sm border border-white/15 bg-[#0B0B0D] px-3 py-2 text-sm text-[#F5F5F7] placeholder:text-zinc-600 focus:border-[#C8A26A] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-zinc-300">
                    Коментар
                  </label>
                  <textarea
                    rows={2}
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="Зручний час для дзвінка або деталі..."
                    className="w-full rounded-sm border border-white/15 bg-[#0B0B0D] px-3 py-2 text-sm text-[#F5F5F7] placeholder:text-zinc-600 focus:border-[#C8A26A] focus:outline-none"
                  />
                </div>

                {error && (
                  <div className="rounded-sm border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] w-full rounded-sm bg-[#C8A26A] px-5 py-3 text-xs font-bold uppercase tracking-wider text-[#0B0B0D] transition-colors hover:bg-[#D8B580] disabled:opacity-60"
                >
                  {submitting ? 'Оформлення...' : `Оформити замовлення · ${formatPrice(totalAmount)}`}
                </button>
                <Link
                  href="/catalog"
                  onClick={handleClose}
                  className="block text-center text-xs font-semibold text-zinc-400 transition-colors hover:text-[#C8A26A]"
                >
                  ← Продовжити вибір у каталозі
                </Link>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
