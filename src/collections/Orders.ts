import { APIError, type CollectionConfig } from 'payload'

import { adminOnly, hideFromBarber } from '../access'
import { extractRelationshipId } from '../lib/booking'
import { upsertClientByPhone } from '../lib/clients'
import {
  acquireOrdersStockLock,
  adjustProductsStock,
  computeOrderSnapshot,
  formatOrderNumber,
  ORDER_STATUSES,
  type OrderStatus,
  resolveStockTransition,
} from '../lib/orders'
import { isValidPhone, normalizePhone } from '../lib/phone'
import {
  notifyAdminNewOrder,
  type OrderTelegramStatus,
  syncAdminOrderTelegramMessage,
} from '../lib/telegram'
import type { Order } from '../payload-types'

type RawOrderItem = {
  product?: unknown
  productTitle?: unknown
  quantity?: unknown
  unitPrice?: unknown
  lineTotal?: unknown
}

function normalizeRequestedItems(rawItems: unknown): Array<{ productId: number; quantity: number }> {
  if (!Array.isArray(rawItems)) return []
  return rawItems
    .map((row) => {
      const item = row as RawOrderItem
      const productId = extractRelationshipId(item?.product)
      const quantity = Number(item?.quantity ?? 1)
      return productId ? { productId, quantity } : null
    })
    .filter((x): x is { productId: number; quantity: number } => x !== null)
}

export const Orders: CollectionConfig = {
  slug: 'orders',
  labels: {
    singular: { uk: 'Замовлення', en: 'Order' },
    plural: { uk: 'Замовлення', en: 'Orders' },
  },
  admin: {
    useAsTitle: 'orderNumber',
    defaultColumns: [
      'orderNumber',
      'customerName',
      'customerPhone',
      'deliveryType',
      'totalAmount',
      'status',
      'createdAt',
      'quickActions',
    ],
    group: { uk: 'Магазин', en: 'Shop' },
    hidden: hideFromBarber,
  },
  access: {
    read: adminOnly,
    create: adminOnly,
    update: adminOnly,
    delete: adminOnly,
  },
  hooks: {
    beforeValidate: [
      ({ data, originalDoc }) => {
        if (!data) return data

        if (typeof data.customerPhone === 'string' && data.customerPhone.trim()) {
          data.customerPhone = normalizePhone(data.customerPhone)
        }

        if (!originalDoc?.id && !data.orderNumber) {
          data.orderNumber = `BAL-TMP-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
        }

        return data
      },
    ],
    beforeChange: [
      async ({ data, originalDoc, req }) => {
        if (req.context?.skipOrderValidation) {
          return data
        }

        const isUpdate = Boolean(originalDoc?.id)
        const nextStatus = ((data.status ?? originalDoc?.status ?? 'new') as OrderStatus)
        if (!ORDER_STATUSES.includes(nextStatus)) {
          throw new APIError('Некоректний статус замовлення.', 400)
        }

        const deliveryType = (data.deliveryType ?? originalDoc?.deliveryType ?? 'pickup') as
          | 'pickup'
          | 'nova_poshta'
        const deliveryAddress = String(
          data.deliveryAddress ?? originalDoc?.deliveryAddress ?? '',
        ).trim()

        if (deliveryType === 'nova_poshta' && !deliveryAddress) {
          throw new APIError('Вкажіть місто та відділення Нової Пошти.', 400)
        }

        const resolvedName = String(data.customerName ?? originalDoc?.customerName ?? '').trim()
        const resolvedPhoneRaw = String(data.customerPhone ?? originalDoc?.customerPhone ?? '').trim()
        if (!resolvedName) {
          throw new APIError("Вкажіть ім'я отримувача.", 400)
        }
        if (!isValidPhone(resolvedPhoneRaw)) {
          throw new APIError('Вкажіть коректний номер телефону.', 400)
        }
        const resolvedPhone = normalizePhone(resolvedPhoneRaw)
        data.customerPhone = resolvedPhone

        await acquireOrdersStockLock(req)

        const rawItems = data.items ?? originalDoc?.items
        const requestedItems = normalizeRequestedItems(rawItems)
        if (requestedItems.length === 0) {
          throw new APIError('Додайте хоча б один товар до замовлення.', 400)
        }

        const currentlyDeducted = Boolean(originalDoc?.stockDeducted)

        if (!isUpdate) {
          const productIds = Array.from(new Set(requestedItems.map((i) => i.productId)))
          const productsRes = await req.payload.find({
            collection: 'products',
            where: { id: { in: productIds } },
            limit: productIds.length,
            depth: 0,
            overrideAccess: true,
            req,
          })
          const productsById = new Map(productsRes.docs.map((p) => [p.id, p]))

          const shouldDeduct = nextStatus !== 'cancelled'
          const snapshot = computeOrderSnapshot(requestedItems, productsById, {
            checkStock: shouldDeduct,
          })

          data.items = snapshot.items
          data.totalAmount = snapshot.totalAmount

          if (shouldDeduct) {
            await adjustProductsStock(req.payload, snapshot.items, 'deduct', req)
            data.stockDeducted = true
          } else {
            data.stockDeducted = false
          }
        } else {
          // On update: if items changed, restore old deducted stock (if any) and re-snapshot/deduct
          const prevItems = normalizeRequestedItems(originalDoc?.items)
          const itemsChanged =
            Array.isArray(data.items) &&
            (prevItems.length !== requestedItems.length ||
              prevItems.some(
                (p, idx) =>
                  p.productId !== requestedItems[idx]?.productId ||
                  p.quantity !== requestedItems[idx]?.quantity,
              ))

          if (itemsChanged) {
            if (currentlyDeducted && prevItems.length > 0) {
              await adjustProductsStock(
                req.payload,
                prevItems.map((i) => ({ product: i.productId, quantity: i.quantity })),
                'restore',
                req,
              )
            }

            const productIds = Array.from(new Set(requestedItems.map((i) => i.productId)))
            const productsRes = await req.payload.find({
              collection: 'products',
              where: { id: { in: productIds } },
              limit: productIds.length,
              depth: 0,
              overrideAccess: true,
              req,
            })
            const productsById = new Map(productsRes.docs.map((p) => [p.id, p]))

            const shouldDeduct = nextStatus !== 'cancelled'
            const snapshot = computeOrderSnapshot(requestedItems, productsById, {
              checkStock: shouldDeduct,
            })
            data.items = snapshot.items
            data.totalAmount = snapshot.totalAmount

            if (shouldDeduct) {
              await adjustProductsStock(req.payload, snapshot.items, 'deduct', req)
              data.stockDeducted = true
            } else {
              data.stockDeducted = false
            }
          } else {
            const transition = resolveStockTransition(nextStatus, currentlyDeducted)
            if (transition === 'deduct') {
              const productIds = Array.from(new Set(requestedItems.map((i) => i.productId)))
              const productsRes = await req.payload.find({
                collection: 'products',
                where: { id: { in: productIds } },
                limit: productIds.length,
                depth: 0,
                overrideAccess: true,
                req,
              })
              const productsById = new Map(productsRes.docs.map((p) => [p.id, p]))
              const snapshot = computeOrderSnapshot(requestedItems, productsById, {
                checkStock: true,
              })
              await adjustProductsStock(req.payload, snapshot.items, 'deduct', req)
              data.stockDeducted = true
            } else if (transition === 'restore') {
              await adjustProductsStock(
                req.payload,
                requestedItems.map((i) => ({ product: i.productId, quantity: i.quantity })),
                'restore',
                req,
              )
              data.stockDeducted = false
            }
          }
        }

        // Auto-link / upsert Client record by normalized phone
        const existingClientId = extractRelationshipId(data.client ?? originalDoc?.client)
        const phoneChanged =
          isUpdate &&
          typeof data.customerPhone === 'string' &&
          normalizePhone(String(originalDoc?.customerPhone ?? '')) !== data.customerPhone

        if (!existingClientId || phoneChanged) {
          const client = await upsertClientByPhone(req.payload, {
            name: resolvedName,
            phone: resolvedPhone,
            req,
          })
          data.client = client.id
        }

        return data
      },
    ],
    afterChange: [
      async ({ doc, previousDoc, operation, req }) => {
        if (operation === 'create') {
          const finalOrderNumber = doc.orderNumber?.startsWith('BAL-TMP-')
            ? formatOrderNumber(doc.id)
            : doc.orderNumber

          let sent: { chatId: string; messageId: number } | null = null

          try {
            const settings = await req.payload.findGlobal({
              slug: 'site-settings',
              depth: 0,
              overrideAccess: true,
              req,
            })
            const targetChatId =
              settings.ordersTelegramChatId?.trim() ||
              process.env.TELEGRAM_ADMIN_CHAT_ID?.trim() ||
              ''

            if (targetChatId) {
              const items = (doc.items ?? []).map((row: NonNullable<Order['items']>[number]) => ({
                productTitle: row.productTitle || 'Товар',
                quantity: row.quantity,
                unitPrice: row.unitPrice ?? 0,
                lineTotal: row.lineTotal ?? 0,
              }))
              sent = await notifyAdminNewOrder({
                orderId: doc.id,
                orderNumber: finalOrderNumber,
                telegramChatId: targetChatId,
                status: doc.status as OrderTelegramStatus,
                deliveryType: doc.deliveryType,
                deliveryAddress: doc.deliveryAddress,
                items,
                totalAmount: doc.totalAmount ?? 0,
                customerName: doc.customerName,
                customerPhone: doc.customerPhone,
                comment: doc.comment,
              })
            }
          } catch (err) {
            req.payload.logger.warn({ err, msg: 'Failed to dispatch Telegram order notification' })
          }

          if (doc.orderNumber?.startsWith('BAL-TMP-') || sent) {
            await req.payload
              .update({
                collection: 'orders',
                id: doc.id,
                overrideAccess: true,
                req,
                context: {
                  ...(req.context ?? {}),
                  skipOrderValidation: true,
                  skipTelegramSync: true,
                },
                data: {
                  ...(doc.orderNumber?.startsWith('BAL-TMP-')
                    ? { orderNumber: finalOrderNumber }
                    : {}),
                  ...(sent
                    ? {
                        telegramAdminChatId: sent.chatId,
                        telegramAdminMessageId: sent.messageId,
                      }
                    : {}),
                },
              })
              .catch((err) => {
                req.payload.logger.warn({ err, msg: 'Failed to finalize order metadata' })
              })
          }

          return {
            ...doc,
            orderNumber: finalOrderNumber,
          }
        }

        if (
          operation === 'update' &&
          doc.status !== previousDoc?.status &&
          !req.context?.skipTelegramSync &&
          doc.telegramAdminChatId &&
          typeof doc.telegramAdminMessageId === 'number'
        ) {
          try {
            const items = (doc.items ?? []).map((row: NonNullable<Order['items']>[number]) => ({
              productTitle: row.productTitle || 'Товар',
              quantity: row.quantity,
              unitPrice: row.unitPrice ?? 0,
              lineTotal: row.lineTotal ?? 0,
            }))
            await syncAdminOrderTelegramMessage({
              orderId: doc.id,
              orderNumber: doc.orderNumber,
              telegramChatId: doc.telegramAdminChatId,
              telegramMessageId: doc.telegramAdminMessageId,
              status: doc.status as OrderTelegramStatus,
              deliveryType: doc.deliveryType,
              deliveryAddress: doc.deliveryAddress,
              items,
              totalAmount: doc.totalAmount ?? 0,
              customerName: doc.customerName,
              customerPhone: doc.customerPhone,
              comment: doc.comment,
            })
          } catch (err) {
            req.payload.logger.warn({ err, msg: 'Failed to sync order status to Telegram' })
          }
        }

        return doc
      },
    ],
  },
  fields: [
    {
      type: 'row',
      fields: [
        {
          name: 'orderNumber',
          type: 'text',
          label: { uk: 'Номер замовлення', en: 'Order number' },
          unique: true,
          index: true,
          admin: { width: '33%', readOnly: true },
        },
        {
          name: 'status',
          type: 'select',
          label: { uk: 'Статус', en: 'Status' },
          required: true,
          defaultValue: 'new',
          index: true,
          options: [
            { value: 'new', label: { uk: 'Нове', en: 'New' } },
            { value: 'confirmed', label: { uk: 'Підтверджено', en: 'Confirmed' } },
            { value: 'completed', label: { uk: 'Видано', en: 'Completed' } },
            { value: 'cancelled', label: { uk: 'Скасовано', en: 'Cancelled' } },
          ],
          admin: { width: '33%' },
        },
        {
          name: 'totalAmount',
          type: 'number',
          label: { uk: 'Сума замовлення, ₴', en: 'Total amount, UAH' },
          min: 0,
          admin: { width: '33%', readOnly: true },
        },
      ],
    },
    {
      type: 'row',
      fields: [
        {
          name: 'deliveryType',
          type: 'select',
          label: { uk: 'Спосіб отримання', en: 'Delivery type' },
          required: true,
          defaultValue: 'pickup',
          options: [
            { value: 'pickup', label: { uk: 'Самовивіз у барбершопі', en: 'Barbershop pickup' } },
            { value: 'nova_poshta', label: { uk: 'Нова Пошта', en: 'Nova Poshta' } },
          ],
          admin: { width: '40%' },
        },
        {
          name: 'deliveryAddress',
          type: 'text',
          label: { uk: 'Місто та відділення Нової Пошти', en: 'Nova Poshta city & branch' },
          admin: {
            width: '60%',
            placeholder: 'м. Київ, відділення №12',
            condition: (data) => data?.deliveryType === 'nova_poshta',
          },
        },
      ],
    },
    {
      name: 'items',
      type: 'array',
      label: { uk: 'Товари', en: 'Items' },
      labels: {
        singular: { uk: 'Товар', en: 'Item' },
        plural: { uk: 'Товари', en: 'Items' },
      },
      required: true,
      minRows: 1,
      fields: [
        {
          type: 'row',
          fields: [
            {
              name: 'product',
              type: 'relationship',
              relationTo: 'products',
              label: { uk: 'Товар', en: 'Product' },
              required: true,
              admin: { width: '40%', allowCreate: false, allowEdit: false },
            },
            {
              name: 'quantity',
              type: 'number',
              label: { uk: 'Кількість', en: 'Quantity' },
              required: true,
              min: 1,
              defaultValue: 1,
              admin: { width: '20%' },
            },
            {
              name: 'unitPrice',
              type: 'number',
              label: { uk: 'Ціна за шт, ₴', en: 'Unit price, UAH' },
              min: 0,
              admin: { width: '20%', readOnly: true },
            },
            {
              name: 'lineTotal',
              type: 'number',
              label: { uk: 'Сума, ₴', en: 'Line total, UAH' },
              min: 0,
              admin: { width: '20%', readOnly: true },
            },
          ],
        },
        {
          name: 'productTitle',
          type: 'text',
          label: { uk: 'Назва на момент замовлення', en: 'Product title snapshot' },
          admin: { readOnly: true },
        },
      ],
    },
    {
      type: 'row',
      fields: [
        {
          name: 'customerName',
          type: 'text',
          label: { uk: "Ім'я отримувача", en: 'Customer name' },
          required: true,
          admin: { width: '50%' },
        },
        {
          name: 'customerPhone',
          type: 'text',
          label: { uk: 'Телефон отримувача', en: 'Customer phone' },
          required: true,
          validate: (value: unknown) =>
            typeof value === 'string' && isValidPhone(value)
              ? true
              : 'Невірний формат телефону (наприклад, +380 67 123 45 67)',
          admin: { width: '50%', placeholder: '+380 67 123 45 67' },
        },
      ],
    },
    {
      name: 'comment',
      type: 'textarea',
      label: { uk: 'Коментар до замовлення', en: 'Order comment' },
    },
    {
      name: 'client',
      type: 'relationship',
      relationTo: 'clients',
      label: { uk: 'Клієнт', en: 'Client' },
      index: true,
      admin: { position: 'sidebar' },
    },
    {
      name: 'stockDeducted',
      type: 'checkbox',
      defaultValue: false,
      admin: { hidden: true, readOnly: true },
    },
    {
      name: 'telegramAdminChatId',
      type: 'text',
      admin: { hidden: true, readOnly: true },
    },
    {
      name: 'telegramAdminMessageId',
      type: 'number',
      admin: { hidden: true, readOnly: true },
    },
    {
      name: 'quickActions',
      type: 'ui',
      label: { uk: 'Дії', en: 'Actions' },
      admin: {
        components: {
          Cell: '/components/admin/OrderActionsCell#OrderActionsCell',
        },
      },
    },
  ],
}
