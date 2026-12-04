import { sql } from '@payloadcms/db-postgres/drizzle'
import { APIError, type Payload, type PayloadRequest } from 'payload'

import type { Product } from '@/payload-types'

export const ORDER_STATUSES = ['new', 'confirmed', 'completed', 'cancelled'] as const
export type OrderStatus = (typeof ORDER_STATUSES)[number]

export const ORDER_DELIVERY_TYPES = ['pickup', 'nova_poshta'] as const
export type OrderDeliveryType = (typeof ORDER_DELIVERY_TYPES)[number]

export type RequestedOrderItem = {
  productId: number
  quantity: number
}

export type OrderItemSnapshot = {
  product: number
  productTitle: string
  quantity: number
  unitPrice: number
  lineTotal: number
}

const ORDERS_ADVISORY_LOCK_KEY = 824001

/**
 * Acquires a transaction-scoped Postgres advisory lock for order stock updates
 * so concurrent checkouts cannot oversell the last unit of a product.
 */
export async function acquireOrdersStockLock(req: PayloadRequest): Promise<void> {
  if (!req.transactionID) return
  const dbAdapter = req.payload.db as {
    sessions?: Record<string, { db?: { execute: (query: unknown) => Promise<unknown> } }>
  }
  const sessionDb = dbAdapter.sessions?.[String(req.transactionID)]?.db
  if (!sessionDb) return
  await sessionDb.execute(sql`SELECT pg_advisory_xact_lock(${ORDERS_ADVISORY_LOCK_KEY})`)
}

export function formatOrderNumber(id: number): string {
  return `BAL-${1000 + id}`
}

export function resolveStockTransition(
  nextStatus: OrderStatus,
  currentlyDeducted: boolean,
): 'deduct' | 'restore' | 'none' {
  if (!currentlyDeducted && nextStatus !== 'cancelled') {
    return 'deduct'
  }
  if (currentlyDeducted && nextStatus === 'cancelled') {
    return 'restore'
  }
  return 'none'
}

export function computeOrderSnapshot(
  requestedItems: RequestedOrderItem[],
  productsById: Map<number, Product>,
  { checkStock = true }: { checkStock?: boolean } = {},
): { items: OrderItemSnapshot[]; totalAmount: number } {
  if (!requestedItems.length) {
    throw new APIError('Кошик порожній. Додайте хоча б один товар.', 400)
  }

  // Merge duplicate productIds
  const mergedQty = new Map<number, number>()
  for (const item of requestedItems) {
    if (!Number.isInteger(item.productId) || item.productId <= 0) {
      throw new APIError('Некоректний ідентифікатор товару.', 400)
    }
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      throw new APIError('Кількість товару має бути не менше 1.', 400)
    }
    mergedQty.set(item.productId, (mergedQty.get(item.productId) ?? 0) + item.quantity)
  }

  const items: OrderItemSnapshot[] = []
  let totalAmount = 0

  for (const [productId, quantity] of mergedQty.entries()) {
    const product = productsById.get(productId)
    if (!product) {
      throw new APIError('Один із обраних товарів не знайдено.', 400)
    }

    const availableStock = Math.max(0, product.stockQuantity ?? 0)
    if (checkStock && availableStock < quantity) {
      if (availableStock === 0) {
        throw new APIError(`Товар «${product.title}» закінчився на складі.`, 409)
      }
      throw new APIError(
        `Недостатньо товару «${product.title}» на складі (доступно ${availableStock} шт).`,
        409,
      )
    }

    const unitPrice = Math.max(0, product.price)
    const lineTotal = unitPrice * quantity
    totalAmount += lineTotal

    items.push({
      product: product.id,
      productTitle: product.title,
      quantity,
      unitPrice,
      lineTotal,
    })
  }

  return { items, totalAmount }
}

export async function adjustProductsStock(
  payload: Payload,
  items: Array<{ product: number; quantity: number }>,
  direction: 'deduct' | 'restore',
  req?: PayloadRequest,
): Promise<void> {
  const productIds = Array.from(new Set(items.map((i) => i.product)))
  if (productIds.length === 0) return

  const res = await payload.find({
    collection: 'products',
    where: { id: { in: productIds } },
    limit: productIds.length,
    depth: 0,
    overrideAccess: true,
    req,
  })

  const productMap = new Map(res.docs.map((p) => [p.id, p]))

  for (const item of items) {
    const prod = productMap.get(item.product)
    if (!prod) continue
    const current = Math.max(0, prod.stockQuantity ?? 0)
    const nextQty =
      direction === 'deduct' ? Math.max(0, current - item.quantity) : current + item.quantity

    prod.stockQuantity = nextQty
    await payload.update({
      collection: 'products',
      id: prod.id,
      overrideAccess: true,
      req,
      data: {
        stockQuantity: nextQty,
        inStock: nextQty > 0,
      },
    })
  }
}
