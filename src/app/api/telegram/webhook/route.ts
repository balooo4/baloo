import configPromise from '@payload-config'
import { webhookCallback } from 'grammy'
import { NextResponse } from 'next/server'
import { getPayload } from 'payload'

import { createBalooBot } from '@/bot/create-bot'
import { verifyTelegramWebhookSecret } from '@/lib/production'

export const dynamic = 'force-dynamic'

let cachedHandlerPromise: Promise<(req: Request) => Promise<Response>> | null = null

async function getWebhookHandler(token: string) {
  if (!cachedHandlerPromise) {
    cachedHandlerPromise = (async () => {
      const payload = await getPayload({ config: configPromise })
      const bot = createBalooBot(payload, token)
      await bot.init()
      return webhookCallback(bot, 'std/http')
    })().catch((err) => {
      cachedHandlerPromise = null
      throw err
    })
  }
  return cachedHandlerPromise
}

export async function POST(request: Request) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim()
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim()

  if (!token || !expectedSecret) {
    return NextResponse.json(
      { error: 'Telegram webhook is not configured.' },
      { status: 503 },
    )
  }

  const headerSecret = request.headers.get('x-telegram-bot-api-secret-token')
  if (!verifyTelegramWebhookSecret(headerSecret, expectedSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const handler = await getWebhookHandler(token)
  return handler(request)
}
