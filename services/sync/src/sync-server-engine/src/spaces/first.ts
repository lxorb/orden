import { noteMade, takeSeq } from '../notes'
import { type Env, newId, storedFirst } from '../../../sync-server/src/api'
import { spaceMade } from './space'
import { welcomeNote } from './welcome'

const SPACE = 'Notes'
const NOTE = 'Read me.md'
const ICON = 'NotebookPen'
export async function withFirstSpace(env: Env, userId: string, account: D1PreparedStatement): Promise<void> {
  const id = newId()
  const { note, insert, version } = await noteMade(env, id, NOTE, welcomeNote())
  await storedFirst(env, note.hash, welcomeNote(), () =>
    env.DB.batch([account, spaceMade(env, id, userId, SPACE, ICON), takeSeq(env, id), insert, version]),
  )
}
