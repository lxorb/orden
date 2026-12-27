import type { Alias, Item } from '@orden/pass/types'
import { inTurn, log } from '../../platform/src/api'
import { AliasRefused, type AliasClient, type AliasStats } from './alias-http'
import { aliasClient } from './aliases'
import { mayEditItem } from './share-rules'
import { pass } from './store.svelte'

const isManual = ({ provider, remoteId }: Alias): boolean => provider === 'manual' || remoteId === ''
const isOn = ({ content }: Item): boolean => content.kind === 'alias' && content.enabled && !isManual(content)
const owesStop = (item: Item): boolean => item.trashed !== null && isOn(item)
async function clientFor(content: Alias): Promise<AliasClient | null> {
  if (isManual(content)) return null
  const account = await pass.aliasProvider()
  if (account?.provider !== content.provider) return null
  return aliasClient(account.provider, account.key)
}
export async function aliasStats(content: Alias): Promise<AliasStats | null> {
  const client = await clientFor(content)
  return client ? await client.stats(content.remoteId) : null
}
async function agreed(id: string, wanted: boolean | null): Promise<boolean> {
  return await inTurn(
    () => `orden:pass-alias:${id}`,
    async (turn) => {
      await pass.catchUp()
      const item = pass.items.find((one) => one.id === id)
      if (item?.content.kind !== 'alias') return false
      const { content } = item
      const client = await clientFor(content)
      if (!client) return false
      if (item.trashed !== null && !owesStop(item)) return true
      const on = item.trashed === null ? wanted : false
      const enabled = await (on === null ? client.enabled(content.remoteId) : client.setEnabled(content.remoteId, on))
      if (enabled !== content.enabled) await turn.write(() => pass.update(id, (now) => ({ ...now, enabled })))
      return true
    },
  )
}
export async function seenAlias(id: string): Promise<void> {
  await agreed(id, null)
}
export async function switchedAlias(id: string, content: Alias, on: boolean): Promise<void> {
  if (isManual(content)) await pass.update(id, (now) => ({ ...now, enabled: on }))
  else if (!(await agreed(id, on))) throw new TypeError('pass: no service for this alias')
}
export async function stoppedAliases(): Promise<void> {
  for (const { id } of pass.items.filter((one) => owesStop(one) && mayEditItem(one, pass.vaults))) {
    await agreed(id, false).catch((error: unknown) => {
      log('warn', `pass: an alias in the trash is still on: ${error instanceof Error ? error.name : ''}`)
    })
  }
}
export async function stoppedBeforeGone(items: readonly Item[]): Promise<(item: Item) => boolean> {
  const settled = new Set<string>()
  for (const { id } of items.filter((one) => isOn(one) && mayEditItem(one, pass.vaults))) {
    try {
      await agreed(id, false)
      settled.add(id)
    } catch (error) {
      if (error instanceof AliasRefused && error.status < 500 && error.status !== 429) settled.add(id)
      if (error instanceof TypeError) break
    }
  }
  return (item) => !isOn(item) || settled.has(item.id)
}
