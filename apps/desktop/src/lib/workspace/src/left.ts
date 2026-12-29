import { log } from '../../platform/src/api'
import { failed } from './notices.svelte'

export async function each<T, Done>(
  all: readonly T[],
  run: (one: T) => Promise<Done>,
): Promise<{ went: Done[]; left: T[]; why?: unknown }> {
  const went: Done[] = []
  const left: T[] = []
  let why: unknown
  for (const one of all) {
    try {
      went.push(await run(one))
    } catch (error) {
      log('warn', `${JSON.stringify(one)} left as it was - ${String(error)}`)
      left.push(one)
      why ??= error
    }
  }
  return { went, left, why }
}
export function tellLeft(
  left: readonly { readonly path: string }[],
  words: 'Not moved' | 'Not done',
  retry: (paths: string[]) => unknown,
): string[] {
  const paths = () => left.map(({ path }) => path)
  if (left.length) failed.tell(words, () => void retry(paths()))
  return paths()
}
