import type { Context } from 'hono'
import { objectBody } from './body'
import type { App } from './types'

type Word = 'q' | 'zone' | 'today' | 'src' | 'plain' | 'email'
export async function wordsOf(context: Context<App>): Promise<(name: Word) => string | undefined> {
  const sent = await objectBody(context)
  return (name) => {
    const said = sent?.[name]
    return typeof said === 'string' ? said : undefined
  }
}
