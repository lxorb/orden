import { type Cost, scrypt } from './scrypt'

export type Asked = Parameters<typeof scrypt>
function started(): Worker | null {
  try {
    return new Worker(new URL('./scrypt-worker.ts', import.meta.url), { type: 'module' })
  } catch {
    return null
  }
}
export async function scryptOffThread(
  password: Uint8Array,
  salt: Uint8Array,
  { n, r, p }: Cost,
  length: number,
): Promise<Uint8Array> {
  const asked: Asked = [password, salt, { n, r, p }, length]
  const worker = started()
  if (!worker) return scrypt(...asked)
  const key = new Promise<Uint8Array>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<Uint8Array>) => resolve(data)
    worker.onerror = () => reject(new Error('the worker stopped'))
  })
  worker.postMessage(asked)
  return key.finally(() => worker.terminate())
}
