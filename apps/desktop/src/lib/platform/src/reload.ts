import { GIVE_UP, writeOwed, written } from '../../parting/src/api'
import { waited } from './timing'

export async function reload(): Promise<void> {
  writeOwed()
  await Promise.race([written(), waited(GIVE_UP)])
  location.reload()
}
