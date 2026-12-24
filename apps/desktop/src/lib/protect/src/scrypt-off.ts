import { Asking } from '../../asking/src/api'
import { type Cost, scrypt } from './scrypt'

export interface Asked {
  asked: Parameters<typeof scrypt>
}
export async function scryptOffThread(
  password: Uint8Array,
  salt: Uint8Array,
  { n, r, p }: Cost,
  length: number,
): Promise<Uint8Array> {
  const asked: Asked['asked'] = [password, salt, { n, r, p }, length]
  const worker = new Asking<Uint8Array>(
    () => new Worker(new URL('./scrypt-worker.ts', import.meta.url), { type: 'module' }),
  )
  const key = await worker.ask({ asked } satisfies Asked)
  worker.end()
  return key ?? scrypt(...asked)
}
