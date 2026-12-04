import configPromise from '@payload-config'
import { NextResponse } from 'next/server'
import { APIError, getPayload } from 'payload'

import { isAdminUser } from '@/access'
import { extractRelationshipId } from '@/lib/booking'
import { ORDER_STATUSES, type OrderStatus } from '@/lib/orders'

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: request.headers })
  if (!user) {
    return NextResponse.json({ error: 'Необхідна авторизація.' }, { status: 401 })
  }

  const isAdmin = isAdminUser(user)
  const barberProfileId = extractRelationshipId(
    (user as { barberProfile?: unknown }).barberProfile,
  )
  if (!isAdmin && !barberProfileId) {
    return NextResponse.json(
      { error: 'Недостатньо прав для оновлення замовлення.' },
      { status: 403 },
    )
  }

  const { id } = await context.params
  const orderId = /^\d+$/.test(id) ? Number(id) : NaN
  if (!Number.isInteger(orderId) || orderId <= 0) {
    return NextResponse.json({ error: 'Некоректний ідентифікатор замовлення.' }, { status: 400 })
  }

  let body: { status?: unknown }
  try {
    body = (await request.json()) as { status?: unknown }
  } catch {
    return NextResponse.json({ error: 'Некоректний JSON.' }, { status: 400 })
  }

  const nextStatus = body.status as OrderStatus
  if (!ORDER_STATUSES.includes(nextStatus)) {
    return NextResponse.json({ error: 'Некоректний статус замовлення.' }, { status: 400 })
  }

  try {
    const updated = await payload.update({
      collection: 'orders',
      id: orderId,
      data: { status: nextStatus },
      overrideAccess: true,
      user,
    })

    return NextResponse.json({
      order: {
        id: updated.id,
        orderNumber: updated.orderNumber,
        status: updated.status,
      },
    })
  } catch (err) {
    if (err instanceof APIError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    throw err
  }
}
