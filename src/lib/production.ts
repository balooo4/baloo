import { timingSafeEqual } from 'node:crypto'

export function verifyTelegramWebhookSecret(
  headerSecret: string | null | undefined,
  expectedSecret: string | null | undefined,
): boolean {
  const expected = expectedSecret?.trim()
  const actual = headerSecret?.trim()
  if (!expected || !actual) return false

  const expectedBuf = Buffer.from(expected, 'utf8')
  const actualBuf = Buffer.from(actual, 'utf8')
  if (expectedBuf.length !== actualBuf.length) return false

  return timingSafeEqual(expectedBuf, actualBuf)
}

export function buildHealthPayload(ok: boolean): { ok: boolean } {
  return { ok }
}
