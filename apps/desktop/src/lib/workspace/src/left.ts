import { log } from '../../platform/src/api'

export async function each<T, Done>(
  all: readonly T[],
  run: (one: T) => Promise<Done>,
): Promise<{ went: Done[]; left: T[] }> {
  const went: Done[] = []
  const left: T[] = []
  for (const one of all) {
    try {
      went.push(await run(one))
    } catch (error) {
      log('warn', `${JSON.stringify(one)} left as it was - ${String(error)}`)
      left.push(one)
    }
  }
  return { went, left }
}
export async function tellLeft(left: string[], words: 'Not moved' | 'Not done', retry: (paths: string[]) => unknown) {
  if (left.length) {
    const { failed } = await import('./notices.svelte')
    failed.tell(words, () => void retry(left))
  }
  return left
}
