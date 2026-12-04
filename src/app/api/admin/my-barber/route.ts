import configPromise from '@payload-config'
import { NextResponse } from 'next/server'
import { getPayload } from 'payload'

import { extractRelationshipId } from '@/lib/booking'

const ALLOWED_BUFFER_MINUTES = [0, 5, 10, 15, 20, 30] as const

async function getBarberActor(request: Request) {
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: request.headers })
  if (!user) {
    return { payload, user: null, barberProfileId: null }
  }
  const barberProfileId = extractRelationshipId(
    (user as { barberProfile?: unknown }).barberProfile,
  )
  return { payload, user, barberProfileId }
}

export async function GET(request: Request) {
  const { payload, user, barberProfileId } = await getBarberActor(request)
  if (!user) {
    return NextResponse.json({ error: 'Необхідна авторизація.' }, { status: 401 })
  }
  if (!barberProfileId) {
    return NextResponse.json(
      { error: 'Профіль барбера не привʼязаний до облікового запису.' },
      { status: 403 },
    )
  }

  const barber = await payload
    .findByID({
      collection: 'barbers',
      id: barberProfileId,
      depth: 0,
      overrideAccess: true,
    })
    .catch(() => null)

  if (!barber) {
    return NextResponse.json({ error: 'Профіль барбера не знайдено.' }, { status: 404 })
  }

  return NextResponse.json({
    barber: {
      id: barber.id,
      name: barber.name,
      bufferMinutes: barber.bufferMinutes ?? 0,
    },
  })
}

export async function PATCH(request: Request) {
  const { payload, user, barberProfileId } = await getBarberActor(request)
  if (!user) {
    return NextResponse.json({ error: 'Необхідна авторизація.' }, { status: 401 })
  }
  if (!barberProfileId) {
    return NextResponse.json(
      { error: 'Профіль барбера не привʼязаний до облікового запису.' },
      { status: 403 },
    )
  }

  let body: { bufferMinutes?: unknown }
  try {
    body = (await request.json()) as { bufferMinutes?: unknown }
  } catch {
    return NextResponse.json({ error: 'Некоректний JSON.' }, { status: 400 })
  }

  const bufferMinutes = Number(body.bufferMinutes)
  if (!ALLOWED_BUFFER_MINUTES.includes(bufferMinutes as (typeof ALLOWED_BUFFER_MINUTES)[number])) {
    return NextResponse.json(
      { error: 'Оберіть перерву 0, 5, 10, 15, 20 або 30 хв.' },
      { status: 400 },
    )
  }

  const updated = await payload.update({
    collection: 'barbers',
    id: barberProfileId,
    data: { bufferMinutes },
    overrideAccess: true,
    user,
  })

  return NextResponse.json({
    barber: {
      id: updated.id,
      name: updated.name,
      bufferMinutes: updated.bufferMinutes ?? 0,
    },
  })
}
