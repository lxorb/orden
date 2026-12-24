import { siteOf } from '@orden/pass/urls'
import type { Alias, Item } from '@orden/pass/types'
import type { AliasAccount } from './alias-account'
import type { AliasAsk, AliasClient, AliasOptions } from './alias-http'
import { aliasContentOf, defaultAsk } from './alias-make'
import { aliasClient } from './aliases'
import { pass } from './store.svelte'

export async function newAlias(hostname: string): Promise<Item | null> {
  if (pass.state !== 'open') return null
  const account = await pass.aliasProvider()
  const vault = pass.vaultForNew()
  if (!account || !vault) return null
  const client = aliasClient(account.provider, account.key)
  const options = await client.options(hostname)
  if (!options.canCreate) return null
  const ask = defaultAsk(account, options, options.prefix)
  const made =
    ask.prefix === '' || ask.suffix === ''
      ? await client.random(hostname, hostname)
      : await client.create({ ...ask, note: hostname }, hostname)
  const title = siteOf(`https://${hostname}`) ?? hostname
  return await kept(client, vault, aliasContentOf(made, account.provider, title))
}
async function kept(
  client: AliasClient,
  vault: string,
  content: Alias,
  folder?: string | null,
  id?: string,
): Promise<Item> {
  try {
    return await pass.create(vault, content, folder, id)
  } catch (error) {
    await client.remove(content.remoteId).catch(() => undefined)
    throw error
  }
}
export async function aliasOptions(): Promise<{ account: AliasAccount; options: AliasOptions } | null> {
  const account = await pass.aliasProvider()
  if (!account) return null
  return { account, options: await aliasClient(account.provider, account.key).options() }
}
export async function createdAlias(
  ask: AliasAsk,
  vault: string,
  content: Alias,
  folder: string | null,
  id: string,
): Promise<Item> {
  const account = await pass.aliasProvider()
  if (!account) throw new Error('pass: no alias service is connected')
  const client = aliasClient(account.provider, account.key)
  const made = await client.create({ ...ask, name: content.name, note: content.note })
  const { note } = content
  return await kept(client, vault, { ...aliasContentOf(made, account.provider, content.title), note }, folder, id)
}
