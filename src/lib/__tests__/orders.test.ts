import { describe, expect, it } from 'vitest'

import type { Product } from '@/payload-types'

import {
  computeOrderSnapshot,
  formatOrderNumber,
  resolveStockTransition,
} from '../orders'

function makeProduct(overrides: Partial<Product>): Product {
  return {
    id: 1,
    title: 'Матова глина',
    slug: 'matova-hlyna',
    category: 'styling',
    price: 550,
    stockQuantity: 5,
    inStock: true,
    updatedAt: '2026-12-04T10:00:00.000Z',
    createdAt: '2026-12-04T10:00:00.000Z',
    ...overrides,
  }
}

describe('formatOrderNumber', () => {
  it('formats sequential human-friendly order numbers', () => {
    expect(formatOrderNumber(1)).toBe('BAL-1001')
    expect(formatOrderNumber(42)).toBe('BAL-1042')
  })
})

describe('resolveStockTransition', () => {
  it('deducts once when transitioning from non-deducted to active status', () => {
    expect(resolveStockTransition('new', false)).toBe('deduct')
    expect(resolveStockTransition('confirmed', false)).toBe('deduct')
    expect(resolveStockTransition('completed', false)).toBe('deduct')
  })

  it('does not double-deduct across active status changes', () => {
    expect(resolveStockTransition('confirmed', true)).toBe('none')
    expect(resolveStockTransition('completed', true)).toBe('none')
  })

  it('restores stock once when transitioning to cancelled', () => {
    expect(resolveStockTransition('cancelled', true)).toBe('restore')
    expect(resolveStockTransition('cancelled', false)).toBe('none')
  })
})

describe('computeOrderSnapshot', () => {
  it('merges duplicate product items and computes line totals & totalAmount', () => {
    const products = new Map<number, Product>([
      [1, makeProduct({ id: 1, title: 'Глина', price: 550, stockQuantity: 4 })],
      [2, makeProduct({ id: 2, title: 'Олія для бороди', price: 420, stockQuantity: 3 })],
    ])

    const result = computeOrderSnapshot(
      [
        { productId: 1, quantity: 1 },
        { productId: 2, quantity: 2 },
        { productId: 1, quantity: 1 },
      ],
      products,
    )

    expect(result.items).toEqual([
      { product: 1, productTitle: 'Глина', quantity: 2, unitPrice: 550, lineTotal: 1100 },
      { product: 2, productTitle: 'Олія для бороди', quantity: 2, unitPrice: 420, lineTotal: 840 },
    ])
    expect(result.totalAmount).toBe(1940)
  })

  it('throws 409 when requested quantity exceeds available stockQuantity', () => {
    const products = new Map<number, Product>([
      [1, makeProduct({ id: 1, title: 'Пудра', price: 480, stockQuantity: 1 })],
    ])

    expect(() =>
      computeOrderSnapshot([{ productId: 1, quantity: 2 }], products),
    ).toThrow(/доступно 1 шт/)
  })

  it('throws 409 when product is out of stock (0)', () => {
    const products = new Map<number, Product>([
      [1, makeProduct({ id: 1, title: 'Шампунь', price: 390, stockQuantity: 0, inStock: false })],
    ])

    expect(() =>
      computeOrderSnapshot([{ productId: 1, quantity: 1 }], products),
    ).toThrow(/закінчився на складі/)
  })
})
