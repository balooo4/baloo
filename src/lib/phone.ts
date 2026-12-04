/**
 * Normalizes Ukrainian phone numbers to `+380XXXXXXXXX` where possible:
 * - `0XXXXXXXXX` (10 digits) -> `+380XXXXXXXXX`
 * - `380XXXXXXXXX` (12 digits) -> `+380XXXXXXXXX`
 * - `80XXXXXXXXX` (11 digits) -> `+380XXXXXXXXX`
 */
export function normalizePhone(input: string): string {
  const trimmed = input.trim()
  const digits = trimmed.replace(/\D/g, '')
  if (!digits) return trimmed

  if (digits.length === 10 && digits.startsWith('0')) {
    return `+38${digits}`
  }
  if (digits.length === 11 && digits.startsWith('80')) {
    return `+3${digits}`
  }
  if (digits.length === 12 && digits.startsWith('380')) {
    return `+${digits}`
  }
  if (trimmed.startsWith('+')) {
    return `+${digits}`
  }
  return digits.length >= 9 ? `+${digits}` : trimmed
}

export function isValidPhone(input: string): boolean {
  const trimmed = input.trim()
  if (!/^\+?[\d\s()-]{9,20}$/.test(trimmed)) return false
  const digits = normalizePhone(trimmed).replace(/\D/g, '')
  return digits.length >= 10 && digits.length <= 15
}
