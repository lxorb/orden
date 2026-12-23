import { GIVE_UP, wordsKept, writeOwed } from '../../parting/src/api'
import { waited } from './timing'

export async function reload(): Promise<void> {
  writeOwed()
  await Promise.race([wordsKept(), waited(GIVE_UP)])
  location.reload()
}
