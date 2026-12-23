import type { CardBrand } from './types'

export function brandOf(number: string): CardBrand {
  const digits = number.replace(/\D/g, '')
  if (digits.startsWith('4')) return 'visa'
  if (/^(5[1-5]|2(2[2-9]|[3-6]\d|7[01]|720))/.test(digits)) return 'mastercard'
  if (/^3[47]/.test(digits)) return 'amex'
  if (/^(6011|65|64[4-9]|622)/.test(digits)) return 'discover'
  return 'other'
}
const EXPIRY = [
  /^(?<year>\d{4})[-/.](?<month>\d{1,2})(?:[-/.]\d{1,2})?(?:[T ].*)?$/,
  /^(?<month>\d{1,2})\s*[-/.]\s*(?<year>\d{2}|\d{4})$/,
  /^(?<month>\d{2})(?<year>\d{2})$/,
  /^(?<month>\d{2})(?<year>\d{4})$/,
  /^(?<year>\d{4})(?<month>\d{2})$/,
]
export function yearMonthOf(year: string, month: string): string {
  const y = Number(year) + (year.trim().length <= 2 ? 2000 : 0)
  const m = Number(month)
  if (year.trim() === '' || !Number.isInteger(y) || !Number.isInteger(m) || y < 1900 || y > 2999 || m < 1 || m > 12)
    return ''
  return `${String(y)}-${String(m).padStart(2, '0')}`
}
export function expiryOf(text: string): string {
  const trimmed = text.trim()
  const { year = '', month = '' } = EXPIRY.map((shape) => shape.exec(trimmed)?.groups).find((one) => one) ?? {}
  return yearMonthOf(year, month)
}
export function shortExpiry(text: string): string {
  const [year = '', month = ''] = expiryOf(text).split('-')
  return month ? `${month}/${year.slice(2)}` : text
}
