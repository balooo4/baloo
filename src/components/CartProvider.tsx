'use client'

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react'

import { CartDrawer } from './CartDrawer'

export type CartItem = {
  productId: number
  slug: string
  title: string
  price: number
  volume: string | null
  imageUrl: string | null
  stockQuantity: number
  quantity: number
}

type CartContextValue = {
  items: CartItem[]
  totalItems: number
  totalAmount: number
  isOpen: boolean
  openCart: () => void
  closeCart: () => void
  addItem: (item: Omit<CartItem, 'quantity'>, quantity?: number) => void
  updateQuantity: (productId: number, quantity: number) => void
  removeItem: (productId: number) => void
  clearCart: () => void
}

const STORAGE_KEY = 'baloo_cart_v1'
const EMPTY_CART: CartItem[] = []
const listeners = new Set<() => void>()
let cachedRaw: string | null = null
let cachedItems: CartItem[] = EMPTY_CART

function readCartSnapshot(): CartItem[] {
  if (typeof window === 'undefined') return EMPTY_CART
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw === cachedRaw) return cachedItems
    cachedRaw = raw
    if (!raw) {
      cachedItems = EMPTY_CART
      return cachedItems
    }
    const parsed = JSON.parse(raw) as unknown
    cachedItems = Array.isArray(parsed)
      ? parsed.filter(
          (x): x is CartItem =>
            Boolean(x) &&
            typeof x === 'object' &&
            typeof (x as CartItem).productId === 'number' &&
            typeof (x as CartItem).quantity === 'number' &&
            (x as CartItem).quantity > 0,
        )
      : EMPTY_CART
    return cachedItems
  } catch {
    return EMPTY_CART
  }
}

function writeCartSnapshot(next: CartItem[]) {
  cachedItems = next
  try {
    const serialized = JSON.stringify(next)
    cachedRaw = serialized
    window.localStorage.setItem(STORAGE_KEY, serialized)
  } catch {
    // Ignore storage quota errors
  }
  for (const listener of listeners) {
    listener()
  }
}

function subscribeCart(listener: () => void) {
  listeners.add(listener)
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) listener()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

const CartContext = createContext<CartContextValue | null>(null)

export function CartProvider({ children }: { children: React.ReactNode }) {
  const items = useSyncExternalStore(subscribeCart, readCartSnapshot, () => EMPTY_CART)
  const [isOpen, setIsOpen] = useState(false)

  const openCart = useCallback(() => setIsOpen(true), [])
  const closeCart = useCallback(() => setIsOpen(false), [])

  const addItem = useCallback((item: Omit<CartItem, 'quantity'>, quantity = 1) => {
    if (item.stockQuantity <= 0 || quantity <= 0) return
    const prev = readCartSnapshot()
    const existing = prev.find((p) => p.productId === item.productId)
    const next = existing
      ? prev.map((p) =>
          p.productId === item.productId
            ? { ...item, quantity: Math.max(1, Math.min(item.stockQuantity, existing.quantity + quantity)) }
            : p,
        )
      : [...prev, { ...item, quantity: Math.min(item.stockQuantity, Math.max(1, quantity)) }]
    writeCartSnapshot(next)
  }, [])

  const updateQuantity = useCallback((productId: number, quantity: number) => {
    const prev = readCartSnapshot()
    const next =
      quantity <= 0
        ? prev.filter((p) => p.productId !== productId)
        : prev.map((p) =>
            p.productId === productId
              ? { ...p, quantity: Math.min(Math.max(1, quantity), Math.max(1, p.stockQuantity)) }
              : p,
          )
    writeCartSnapshot(next)
  }, [])

  const removeItem = useCallback((productId: number) => {
    writeCartSnapshot(readCartSnapshot().filter((p) => p.productId !== productId))
  }, [])

  const clearCart = useCallback(() => {
    writeCartSnapshot(EMPTY_CART)
  }, [])

  const totalItems = useMemo(() => items.reduce((sum, i) => sum + i.quantity, 0), [items])
  const totalAmount = useMemo(
    () => items.reduce((sum, i) => sum + i.price * i.quantity, 0),
    [items],
  )

  const value = useMemo<CartContextValue>(
    () => ({
      items,
      totalItems,
      totalAmount,
      isOpen,
      openCart,
      closeCart,
      addItem,
      updateQuantity,
      removeItem,
      clearCart,
    }),
    [
      items,
      totalItems,
      totalAmount,
      isOpen,
      openCart,
      closeCart,
      addItem,
      updateQuantity,
      removeItem,
      clearCart,
    ],
  )

  return (
    <CartContext.Provider value={value}>
      {children}
      <CartDrawer />
    </CartContext.Provider>
  )
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext)
  if (!ctx) {
    throw new Error('useCart must be used within CartProvider')
  }
  return ctx
}
