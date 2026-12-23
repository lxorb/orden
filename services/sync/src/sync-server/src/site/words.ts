import type { Env } from '../types'

export function forgetWords(env: Env, noteId: string): D1PreparedStatement {
  return env.DB.prepare('delete from note_search where note_id = ?').bind(noteId)
}
