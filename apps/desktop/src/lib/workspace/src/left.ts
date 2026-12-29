import { abreast, log } from '../../platform/src/api'
import { failed } from './notices.svelte'

export const TOGETHER = 32
export interface Ended<Done, T = Done> {
  went: Done[]
  left: T[]
  why?: unknown
}
export async function each<T, Done>(
  all: readonly T[],
  run: (one: T) => Promise<Done>,
  most = 1,
): Promise<Ended<Done, T>> {
  const tried = async (one: T): Promise<Ended<Done, T>> => {
    try {
      return { went: [await run(one)], left: [] }
    } catch (why) {
      log('warn', `${JSON.stringify(one, ['id', 'path', 'from', 'to'])} left as it was - ${String(why)}`)
      return { went: [], left: [one], why }
    }
  }
  const ended = await abreast(all, tried, most)
  const why = ended.find((one) => one.left.length)?.why
  return { went: ended.flatMap((one) => one.went), left: ended.flatMap((one) => one.left), why }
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
