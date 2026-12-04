import { describe, expect, it } from 'vitest'

import { buildHealthPayload, verifyTelegramWebhookSecret } from '../production'

describe('verifyTelegramWebhookSecret', () => {
  it('returns true for matching non-empty secrets', () => {
    expect(verifyTelegramWebhookSecret('super-secret-123', 'super-secret-123')).toBe(true)
  })

  it('returns false for missing, empty, or mismatched secrets', () => {
    expect(verifyTelegramWebhookSecret(undefined, 'super-secret-123')).toBe(false)
    expect(verifyTelegramWebhookSecret('super-secret-123', undefined)).toBe(false)
    expect(verifyTelegramWebhookSecret('', '')).toBe(false)
    expect(verifyTelegramWebhookSecret('wrong', 'super-secret-123')).toBe(false)
    expect(verifyTelegramWebhookSecret('super-secret-124', 'super-secret-123')).toBe(false)
  })
})

describe('buildHealthPayload', () => {
  it('returns { ok: true } when healthy and { ok: false } when unhealthy', () => {
    expect(buildHealthPayload(true)).toEqual({ ok: true })
    expect(buildHealthPayload(false)).toEqual({ ok: false })
  })
})
