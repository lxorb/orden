import { blank } from '@orden/pass/envelope'
import type { Alias } from '@orden/pass/types'
import type { AliasAccount } from './alias-account'
import type { AliasAsk, AliasMade, AliasOptions, AliasService } from './alias-http'

export function aliasContentOf(made: AliasMade, provider: AliasService, title: string): Alias {
  return {
    ...blank('alias'),
    title: title || made.address,
    note: made.note,
    address: made.address,
    provider,
    remoteId: made.remoteId,
    enabled: made.enabled,
    mailboxes: made.mailboxes,
    name: made.name,
  }
}
export function defaultAsk(account: AliasAccount, options: AliasOptions, prefix: string): AliasAsk {
  const usable = options.suffixes.filter((one) => !one.premium)
  const suffix =
    options.suffixes.find((one) => one.value === account.suffix || one.label === account.suffix) ??
    usable[0] ??
    options.suffixes[0]
  const mailbox =
    options.mailboxes.find((one) => one.id === account.mailbox) ??
    options.mailboxes.find((one) => one.isDefault) ??
    options.mailboxes[0]
  return {
    prefix,
    suffix: suffix?.value ?? '',
    mailboxes: mailbox ? [mailbox.id] : [],
    name: '',
    note: '',
  }
}
