import { Hono } from 'hono'
import {
  type Env,
  LONGEST_PATH,
  NOT_AN_OBJECT,
  now,
  objectBody,
  staysInside,
  type Variables,
} from '../../../sync-server/src/api'
import { atLeast, spaceOf } from './space'

const isFolder = (sent: unknown): sent is string =>
  typeof sent === 'string' && sent.length <= LONGEST_PATH && staysInside(sent)
export const spaceVault = new Hono<{ Bindings: Env; Variables: Variables }>()
spaceVault.put('/:id/vault', atLeast('write'), async (context) => {
  const { id } = spaceOf(context)
  const body = await objectBody(context)
  if (!body) return context.json({ error: NOT_AN_OBJECT }, 400)
  const folder = body.vault
  if (!isFolder(folder)) return context.json({ error: 'vault is the templates folder, or empty for none' }, 400)
  await context.env.DB.prepare(
    `update spaces set vault = ?1, updated_at = ?2
      where id = ?3 and (vault is null or (vault = '' and ?1 <> ''))`,
  )
    .bind(folder, now(), id)
    .run()
  const held = await context.env.DB.prepare('select vault from spaces where id = ?')
    .bind(id)
    .first<{ vault: string | null }>()
  return context.json({ vault: held?.vault ?? folder })
})
