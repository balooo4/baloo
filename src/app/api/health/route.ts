import configPromise from '@payload-config'
import { NextResponse } from 'next/server'
import { getPayload } from 'payload'

import { buildHealthPayload } from '@/lib/production'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const payload = await getPayload({ config: configPromise })
    const dbAdapter = payload.db as {
      pool?: { query: (sql: string) => Promise<unknown> }
    }
    if (dbAdapter.pool?.query) {
      await dbAdapter.pool.query('SELECT 1')
    }
    return NextResponse.json(buildHealthPayload(true), { status: 200 })
  } catch (err) {
    console.error('[api/health] Database healthcheck failed:', err)
    return NextResponse.json(buildHealthPayload(false), { status: 503 })
  }
}
