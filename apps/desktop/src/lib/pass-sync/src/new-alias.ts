import { siteOf } from '@orden/pass/urls'
import type { Alias, Item } from '@orden/pass/types'
import type { AliasAccount } from './alias-account'
import type { AliasAsk, AliasClient, AliasOptions } from './alias-http'
import { aliasContentOf, defaultAsk } from './alias-make'
import { aliasClient } from './aliases'
import { pass } from './store.svelte'

function titleFor(hostname: string | undefined, address: string): string {
  if (!hostname) return address
  return siteOf(`https://${hostname}`) ?? hostname
}
export async function newAlias(prefix?: string, hostname?: string): Promise<Item | null> {
  if (pass.state !== 'open') return null
  const account = await pass.aliasProvider()
  const chosen = pass.vaults.find((one) => one.id === pass.settings.defaultVault)
  const vault = (chosen ?? pass.vaults[0])?.id
  if (!account || !vault) return null
  const client = aliasClient(account.provider, account.key)
  const options = await client.options(hostname)
  if (!options.canCreate) return null
  const typed = prefix?.trim() ?? ''
  const ask = defaultAsk(account, options, typed === '' ? options.prefix : typed)
  const note = hostname ?? ''
  const made =
    ask.prefix === '' || ask.suffix === ''
      ? await client.random(note, hostname)
      : await client.create({ ...ask, note }, hostname)
  return await kept(client, vault, aliasContentOf(made, account.provider, titleFor(hostname, made.address)))
}
async function kept(client: AliasClient, vault: string, content: Alias, folder?: string | null): Promise<Item> {
  try {
    return await pass.create(vault, content, folder)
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
export async function createdAlias(ask: AliasAsk, vault: string, content: Alias, folder: string | null): Promise<Item> {
  const account = await pass.aliasProvider()
  if (!account) throw new Error('pass: no alias service is connected')
  const client = aliasClient(account.provider, account.key)
  const made = await client.create({ ...ask, name: content.name, note: content.note })
  const { note } = content
  return await kept(client, vault, { ...aliasContentOf(made, account.provider, content.title), note }, folder)
}
