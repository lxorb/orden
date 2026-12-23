import 'fake-indexeddb/auto'
import { vi } from 'vitest'
import { owed } from '../../held-database/src/api'

const owedSync = owed<{ kind: 'wrote'; path: string }>('sync')
interface Line {
  say(kind: string, what: Record<string, unknown>): void
}
export async function owesWords(line: Line, account: string, path: string) {
  await owedSync.owe(account, `wrote:${path}`, { kind: 'wrote', path })
  line.say('sync-owed', { account })
}
export const settled = (account: string) =>
  vi.waitFor(async () => {
    if ((await owedSync.of(account)).length) throw new Error(`${account} still owes`)
  })
export const forgiven = async (account: string) => owedSync.paid(await owedSync.of(account))
