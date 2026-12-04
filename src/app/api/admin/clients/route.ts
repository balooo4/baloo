import configPromise from '@payload-config'
import { NextResponse } from 'next/server'
import { getPayload } from 'payload'

import { normalizePhone } from '@/lib/phone'

export async function GET(request: Request) {
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: request.headers })
  if (!user) {
    return NextResponse.json({ error: 'Необхідна авторизація.' }, { status: 401 })
  }

  const { searchParams } = new URL(request.url)
  const idParam = searchParams.get('id')
  if (idParam && /^\d+$/.test(idParam)) {
    const clientRes = await payload.find({
      collection: 'clients',
      where: { id: { equals: Number(idParam) } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    const doc = clientRes.docs[0]
    if (!doc) {
      return NextResponse.json({ error: 'Клієнта не знайдено.' }, { status: 404 })
    }
    const client = {
      id: doc.id,
      name: doc.name,
      phone: doc.phone,
      notes: doc.notes ?? '',
      visitsCount: doc.visitsCount ?? 0,
      noShowCount: doc.noShowCount ?? 0,
      lastVisitAt: doc.lastVisitAt ?? null,
    }
    return NextResponse.json({ client, clients: [client] })
  }

  const q = (searchParams.get('q') ?? '').trim()
  const digits = q.replace(/\D/g, '')
  const normalized = digits.length >= 4 ? normalizePhone(q) : ''

  const res = await payload.find({
    collection: 'clients',
    where: q
      ? {
          or: [
            { name: { contains: q } },
            { phone: { contains: q } },
            ...(normalized ? [{ phone: { contains: normalized } }] : []),
            ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : []),
          ],
        }
      : undefined,
    sort: '-lastVisitAt',
    limit: 15,
    depth: 0,
    overrideAccess: true,
  })

  return NextResponse.json({
    clients: res.docs.map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      notes: c.notes ?? '',
      visitsCount: c.visitsCount ?? 0,
      noShowCount: c.noShowCount ?? 0,
      lastVisitAt: c.lastVisitAt ?? null,
    })),
  })
}

export async function PATCH(request: Request) {
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: request.headers })
  if (!user) {
    return NextResponse.json({ error: 'Необхідна авторизація.' }, { status: 401 })
  }

  let body: { clientId?: unknown; notes?: unknown }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return NextResponse.json({ error: 'Некоректний JSON.' }, { status: 400 })
  }

  const clientId = Number(body.clientId)
  if (!Number.isInteger(clientId) || clientId <= 0) {
    return NextResponse.json({ error: 'Некоректний clientId.' }, { status: 400 })
  }

  const notes = typeof body.notes === 'string' ? body.notes : ''

  const updated = await payload.update({
    collection: 'clients',
    id: clientId,
    data: { notes },
    overrideAccess: true,
    user,
  })

  return NextResponse.json({
    client: {
      id: updated.id,
      notes: updated.notes ?? '',
    },
  })
}
