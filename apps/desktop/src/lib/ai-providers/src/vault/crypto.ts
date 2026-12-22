export async function fingerprint(secret: string): Promise<string> {
  const said = new TextEncoder().encode(`nib ai vault ${secret}`)
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', said))
  return [...digest.slice(0, 16)].map((one) => one.toString(16).padStart(2, '0')).join('')
}
export async function freshName(secret: string): Promise<string> {
  return `ai-${crypto.randomUUID().slice(0, 8)}-${await fingerprint(secret)}`
}
export const printIn = (name: string): string | undefined => /^ai-[0-9a-f]{8}-([0-9a-f]{32})$/.exec(name)?.[1]
