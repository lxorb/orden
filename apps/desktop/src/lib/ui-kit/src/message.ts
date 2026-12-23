export class Left extends Error {}
export function message(error: unknown, fallback: string): string {
  if (error instanceof Left) return ''
  const text = error instanceof Error && !(error instanceof TypeError) ? error.message : ''
  return text || fallback
}
export const attachmentsMissing = (count: number): string =>
  `${count === 1 ? '1 attachment was' : `${String(count)} attachments were`} missing from the export or could not be read`
