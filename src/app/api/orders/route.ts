import configPromise from '@payload-config'
import { NextResponse } from 'next/server'
import { APIError, getPayload } from 'payload'

import { formatOrderNumber, ORDER_DELIVERY_TYPES, type OrderDeliveryType } from '@/lib/orders'
import { isValidPhone, normalizePhone } from '@/lib/phone'

type CheckoutBody = {
  items?: unknown
  customerName?: unknown
  customerPhone?: unknown
  deliveryType?: unknown
  deliveryAddress?: unknown
  comment?: unknown
}

export async function POST(request: Request) {
  let body: CheckoutBody
  try {
    body = (await request.json()) as CheckoutBody
  } catch {
    return NextResponse.json({ error: 'Некоректний формат запиту.' }, { status: 400 })
  }

  const rawItems = Array.isArray(body.items) ? body.items : []
  const items = rawItems
    .map((row) => {
      if (!row || typeof row !== 'object') return null
      const obj = row as { productId?: unknown; quantity?: unknown }
      const productId = Number(obj.productId)
      const quantity = Number(obj.quantity)
      if (!Number.isInteger(productId) || productId <= 0) return null
      if (!Number.isInteger(quantity) || quantity < 1) return null
      return { product: productId, quantity }
    })
    .filter((x): x is { product: number; quantity: number } => x !== null)

  if (items.length === 0 || items.length !== rawItems.length) {
    return NextResponse.json(
      { error: 'Кошик порожній або містить некоректні товари.' },
      { status: 400 },
    )
  }

  const customerName = typeof body.customerName === 'string' ? body.customerName.trim() : ''
  const customerPhoneRaw =
    typeof body.customerPhone === 'string' ? body.customerPhone.trim() : ''
  const deliveryType = body.deliveryType as OrderDeliveryType
  const deliveryAddress =
    typeof body.deliveryAddress === 'string' ? body.deliveryAddress.trim() : ''
  const comment = typeof body.comment === 'string' ? body.comment.trim() : ''

  if (!customerName) {
    return NextResponse.json({ error: "Вкажіть ваше ім'я." }, { status: 400 })
  }
  if (!isValidPhone(customerPhoneRaw)) {
    return NextResponse.json(
      { error: 'Вкажіть коректний номер телефону (наприклад, +380 67 123 45 67).' },
      { status: 400 },
    )
  }
  if (!ORDER_DELIVERY_TYPES.includes(deliveryType)) {
    return NextResponse.json({ error: 'Оберіть спосіб отримання.' }, { status: 400 })
  }
  if (deliveryType === 'nova_poshta' && !deliveryAddress) {
    return NextResponse.json(
      { error: 'Вкажіть місто та відділення Нової Пошти.' },
      { status: 400 },
    )
  }

  const payload = await getPayload({ config: configPromise })

  try {
    const created = await payload.create({
      collection: 'orders',
      overrideAccess: true,
      data: {
        status: 'new',
        deliveryType,
        ...(deliveryType === 'nova_poshta' ? { deliveryAddress } : {}),
        items,
        customerName,
        customerPhone: normalizePhone(customerPhoneRaw),
        ...(comment ? { comment } : {}),
      },
    })

    const orderNumber =
      created.orderNumber && !created.orderNumber.startsWith('BAL-TMP-')
        ? created.orderNumber
        : formatOrderNumber(created.id)

    return NextResponse.json(
      {
        orderId: created.id,
        orderNumber,
        totalAmount: created.totalAmount ?? 0,
      },
      { status: 201 },
    )
  } catch (err) {
    if (err instanceof APIError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    console.error('[api/orders] Unexpected error:', err)
    return NextResponse.json(
      { error: 'Не вдалося оформити замовлення. Спробуйте ще раз.' },
      { status: 500 },
    )
  }
}
