export function parsed(text: string | null, change?: (key: string, value: unknown) => unknown): unknown {
  if (text === null) return null
  try {
    return JSON.parse(text, change) as unknown
  } catch {
    return null
  }
}
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
export const asRecord = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {})
