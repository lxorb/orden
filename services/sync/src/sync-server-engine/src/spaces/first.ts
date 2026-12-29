import { addNote } from '../notes'
import { type Env, newId } from '../../../sync-server/src/api'
import { spaceMade } from './space'
import { welcomeNote } from './welcome'

const SPACE = 'Notes'
const NOTE = 'Read me.md'
const ICON = 'NotebookPen'
export async function withFirstSpace(env: Env, userId: string, account: D1PreparedStatement): Promise<void> {
  const id = newId()
  await env.DB.batch([account, spaceMade(env, id, userId, SPACE, ICON)])
  try {
    await addNote(env, id, NOTE, welcomeNote())
  } catch {
    // An account is worth more than the note it opens with, so a store that
    // baulks here does not cost somebody their sign-in. Nothing tries again:
    // only an account being made is given a space, because a later sign-in
    // cannot tell an empty rail somebody meant from one that went wrong.
  }
}
