import { log } from '../../platform/src/api'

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
export async function tellLeft<T>(left: T[], words: 'Not moved' | 'Not done', retry: (left: T[]) => unknown) {
  if (left.length) {
    const { failed } = await import('./notices.svelte')
    failed.tell(words, () => void retry(left))
  }
  return left
}
