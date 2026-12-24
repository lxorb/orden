const SERVICE = new URL('../../../../../../services/sync/', import.meta.url).href
interface Env {
  db: { exec(sql: string): void }
  close(): void
}
interface Answer<T> {
  status: number
  json: T
}
interface Harness {
  testEnv: () => Env
  signIn: (env: Env, email: string) => Promise<string>
  call: <T>(env: Env, path: string, options?: { token?: string; body?: unknown; method?: string }) => Promise<Answer<T>>
}
interface Worker {
  default: { fetch(request: Request, env: Env): Promise<Response> }
}
const service = (path: string): Promise<unknown> => import(/* @vite-ignore */ `${SERVICE}${path}`)
export const { default: worker } = (await service('src/index.ts')) as Worker
const harness = (await service('test/harness.ts')) as Harness
const { live } = (await service('test/sync2.ts')) as { live: (env: Env) => unknown }
export const { call, signIn } = harness
export function testEnv(): Env {
  const env = harness.testEnv()
  live(env)
  return env
}
