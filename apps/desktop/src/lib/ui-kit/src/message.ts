export class Left extends Error {}
export function message(error: unknown, fallback: string): string {
  if (error instanceof Left) return ''
  const text = error instanceof Error && !(error instanceof TypeError) ? error.message : ''
  return text || fallback
}
