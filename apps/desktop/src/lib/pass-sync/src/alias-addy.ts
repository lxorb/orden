import type { Fields } from '@orden/pass/shape'
import { siteOf } from '@orden/pass/urls'
import type { AliasClient, AliasFetcher, AliasMade, AliasMailbox } from './alias-http'
import { askedAt, countOf, fieldsOf, idOf, listOf, textOf, unreadable } from './alias-http'

const BASE = 'https://app.addy.io/api/v1'
function madeOf(value: unknown): AliasMade {
  const alias = fieldsOf(fieldsOf(value).data)
  if (typeof alias.email !== 'string' || typeof alias.active !== 'boolean') throw unreadable()
  const mailboxes = Array.isArray(alias.recipients) ? alias.recipients.map((one) => textOf(fieldsOf(one).email)) : []
  return {
    remoteId: idOf(alias.id),
    address: alias.email,
    enabled: alias.active,
    mailboxes,
    name: textOf(alias.from_name),
    note: textOf(alias.description),
  }
}
function prefixFor(hostname: string | undefined): string {
  if (!hostname) return ''
  const site = siteOf(`https://${hostname}`) ?? hostname
  return (site.split('.')[0] ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
}
export function addy(key: string, fetcher: AliasFetcher): AliasClient {
  const wanted = { 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/json' }
  const asked = askedAt(BASE, { Authorization: `Bearer ${key}`, ...wanted }, fetcher)
  const mailboxes = async (): Promise<AliasMailbox[]> => {
    const [recipients, account] = await Promise.all([
      asked('/recipients?filter%5Bverified%5D=true'),
      asked('/account-details'),
    ])
    const fallback = textOf(fieldsOf(fieldsOf(account).data).default_recipient_id)
    return listOf(fieldsOf(recipients).data).map((value) => {
      const one = fieldsOf(value)
      const id = idOf(one.id)
      return { id, email: textOf(one.email), isDefault: id === fallback }
    })
  }
  const domains = async (): Promise<{ all: string[]; fallback: string }> => {
    const answer = fieldsOf(await asked('/domain-options'))
    const all = listOf(answer.data)
      .map(textOf)
      .filter((one) => one !== '')
    return { all, fallback: textOf(answer.defaultAliasDomain) || (all[0] ?? '') }
  }
  const made = async (body: Fields): Promise<AliasMade> => madeOf(await asked('/aliases', 'POST', body))
  return {
    mailboxes,
    async options(hostname) {
      const [{ all, fallback }, boxes] = await Promise.all([domains(), mailboxes()])
      const ordered = [...new Set([fallback, ...all])].filter((one) => one !== '')
      return {
        prefix: prefixFor(hostname),
        suffixes: ordered.map((domain) => ({ value: domain, label: `@${domain}`, premium: false })),
        mailboxes: boxes,
        canCreate: ordered.length > 0,
      }
    },
    async create(ask) {
      const body: Fields = { domain: ask.suffix, description: ask.note }
      if (ask.prefix !== '') {
        body.format = 'custom'
        body.local_part = ask.prefix
      }
      if (ask.mailboxes.length) body.recipient_ids = ask.mailboxes
      const alias = await made(body)
      if (ask.name === '') return alias
      return await asked(`/aliases/${encodeURIComponent(alias.remoteId)}`, 'PATCH', { from_name: ask.name }).then(
        () => ({ ...alias, name: ask.name }),
        () => alias,
      )
    },
    async random(note) {
      const { fallback } = await domains()
      if (fallback === '') throw unreadable()
      return await made({ domain: fallback, description: note })
    },
    async enabled(remoteId) {
      return madeOf(await asked(`/aliases/${encodeURIComponent(remoteId)}`)).enabled
    },
    async setEnabled(remoteId, on) {
      if (on) return madeOf(await asked('/active-aliases', 'POST', { id: remoteId })).enabled
      await asked(`/active-aliases/${encodeURIComponent(remoteId)}`, 'DELETE')
      return false
    },
    async remove(remoteId) {
      await asked(`/aliases/${encodeURIComponent(remoteId)}`, 'DELETE')
    },
    async stats(remoteId) {
      const alias = fieldsOf(fieldsOf(await asked(`/aliases/${encodeURIComponent(remoteId)}`)).data)
      return {
        forwarded: countOf(alias.emails_forwarded),
        replied: countOf(alias.emails_replied),
        blocked: countOf(alias.emails_blocked),
        days: null,
      }
    },
  }
}
