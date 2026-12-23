import { Hono } from 'hono'
import { type Env, objectIn, type Variables } from '../../../sync-server/src/api'
import { atLeast, spaceOf } from './space'

const MOST_SHOWN = 500
const MOST_ANSWERS = 5000
const MOST_ANSWER_BYTES = 10 * 1024 * 1024
const KEPT_DAYS = 180
const A_DAY = 24 * 60 * 60 * 1000
const FORMULA = /^[=+\-@\t\r]/
export function sweepAnswers(env: Env, at: number): Promise<unknown> {
  return env.DB.prepare('delete from form_answers where at < ?')
    .bind(at - KEPT_DAYS * A_DAY)
    .run()
}
interface Answer {
  id: string
  note: string
  path: string
  at: number
  answers: Record<string, string>
}
async function answersOf(env: Env, spaceId: string): Promise<Answer[]> {
  const { results } = await env.DB.prepare(
    `select a.id as id, a.note_id as note, n.path as path, a.at as at, a.answers as answers
       from form_answers a
       join notes n on n.id = a.note_id
      where a.space_id = ?
      order by a.at desc
      limit ?`,
  )
    .bind(spaceId, MOST_SHOWN)
    .all<Omit<Answer, 'answers'> & { answers: string }>()
  return results.map((row) => ({
    ...row,
    answers: Object.fromEntries(
      Object.entries(objectIn(row.answers) ?? {}).filter((one): one is [string, string] => typeof one[1] === 'string'),
    ),
  }))
}
export function asCsv(rows: readonly Pick<Answer, 'at' | 'path' | 'answers'>[]): string {
  const asked = [...new Set(rows.flatMap((one) => Object.keys(one.answers)))]
  const cell = (said: string) => {
    const text = FORMULA.test(said) && !Number.isFinite(Number(said)) ? `'${said}` : said
    return `"${text.replace(/"/g, '""')}"`
  }
  const lines = [
    ['when', 'page', ...asked],
    ...rows.map((row) => [new Date(row.at).toISOString(), row.path, ...asked.map((one) => row.answers[one] ?? '')]),
  ]
  return lines.map((line) => `${line.map(cell).join(',')}\n`).join('')
}
export const answers = new Hono<{ Bindings: Env; Variables: Variables }>()
answers.get('/:id/answers', atLeast('owner'), async (context) => {
  const space = spaceOf(context)
  const shown = await answersOf(context.env, space.id)
  const held = await context.env.DB.prepare(
    'select count(*) as many, coalesce(sum(bytes), 0) as bytes from form_answers where space_id = ?',
  )
    .bind(space.id)
    .first<{ many: number; bytes: number }>()
  return context.json({
    answers: shown,
    more: shown.length === MOST_SHOWN,
    keptDays: KEPT_DAYS,
    full: (held?.many ?? 0) >= MOST_ANSWERS || (held?.bytes ?? 0) >= MOST_ANSWER_BYTES,
  })
})
answers.get('/:id/answers.csv', atLeast('owner'), async (context) => {
  return new Response(asCsv(await answersOf(context.env, spaceOf(context).id)), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="answers.csv"',
      'cache-control': 'private, no-store',
    },
  })
})
answers.delete('/:id/answers/:answer', atLeast('owner'), async (context) => {
  await context.env.DB.prepare('delete from form_answers where id = ? and space_id = ?')
    .bind(context.req.param('answer'), spaceOf(context).id)
    .run()
  return context.json({ ok: true })
})
