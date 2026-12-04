import configPromise from '@payload-config'
import { NextResponse } from 'next/server'
import { getPayload, type Where } from 'payload'

import { isAdminUser } from '@/access'
import { extractRelationshipId } from '@/lib/booking'
import { normalizePhone } from '@/lib/phone'

export async function GET(request: Request) {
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
      { error: 'Недостатньо прав для перегляду замовлень.' },
      { status: 403 },
    )
  }

  const { searchParams } = new URL(request.url)
  const clientIdParam = searchParams.get('clientId')
  const phoneParam = (searchParams.get('phone') ?? '').trim()

  const clientId =
    clientIdParam && /^\d+$/.test(clientIdParam) ? Number(clientIdParam) : null
  const normalizedPhone = phoneParam ? normalizePhone(phoneParam) : ''

  if (!clientId && !normalizedPhone) {
    return NextResponse.json({ orders: [] })
  }

  const matchOr: Where[] = []
  if (clientId) {
    matchOr.push({ client: { equals: clientId } })
  }
  if (normalizedPhone) {
    matchOr.push({ customerPhone: { equals: normalizedPhone } })
  }

  const res = await payload.find({
    collection: 'orders',
    where: {
      and: [
        { status: { in: ['new', 'confirmed'] } },
        matchOr.length === 1 ? matchOr[0] : { or: matchOr },
      ],
    },
    sort: '-createdAt',
    limit: 20,
    depth: 0,
    overrideAccess: true,
  })

  return NextResponse.json({
    orders: res.docs.map((ord) => ({
      id: ord.id,
      orderNumber: ord.orderNumber,
      status: ord.status,
      deliveryType: ord.deliveryType,
      totalAmount: ord.totalAmount ?? 0,
      items: (ord.items ?? []).map((item) => ({
        productTitle: item.productTitle || 'Товар',
        quantity: item.quantity,
        lineTotal: item.lineTotal ?? 0,
      })),
    })),
  })
}
