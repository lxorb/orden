import type { Context } from 'hono'
import { objectBody } from './body'
import type { App } from './types'

const UNTIL_THE_NEXT_APP_RELEASE = ['GET']
export const IN_WORDS = [...UNTIL_THE_NEXT_APP_RELEASE, 'POST']
type Word = 'q' | 'zone' | 'today' | 'src' | 'plain' | 'email'
export async function wordsOf(context: Context<App>): Promise<(name: Word) => string | undefined> {
  if (context.req.method === 'GET') return (name) => context.req.query(name)
  const sent = await objectBody(context)
  return (name) => {
    const said = sent?.[name]
    return typeof said === 'string' ? said : undefined
  }
}
