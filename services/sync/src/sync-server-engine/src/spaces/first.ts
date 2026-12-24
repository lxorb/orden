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
  const opening = [account, spaceMade(env, id, userId, SPACE, ICON)]
  const written: { whole?: Promise<unknown> } = {}
  try {
    await storedFirst(env, note.hash, welcomeNote(), () => {
      written.whole = env.DB.batch([...opening, takeSeq(env, id), insert, version])
      return written.whole
    })
  } catch {
    // An account is worth more than the note it opens with, so a store that
    // baulks here does not cost somebody their sign-in. Nothing tries again:
    // only an account being made is given a space, because a later sign-in
    // cannot tell an empty rail somebody meant from one that went wrong.
  }
  await (written.whole ?? env.DB.batch(opening))
}
