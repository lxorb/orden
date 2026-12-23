import { jsonIn, recordIn } from '@orden/pass/shape'
import type { AliasService } from './alias-http'

export interface AliasAccount {
  provider: AliasService
  key: string
  mailbox: string | null
  suffix: string | null
}
const SERVICES: readonly string[] = ['simplelogin', 'addy']
const textOrNull = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null)
export function aliasAccountIn(text: string): AliasAccount | null {
  const { provider, key, mailbox, suffix } = recordIn(jsonIn(text)) ?? {}
  if (typeof provider !== 'string' || !SERVICES.includes(provider)) return null
  if (typeof key !== 'string' || key === '') return null
  return {
    provider: provider as AliasService,
    key,
    mailbox: textOrNull(mailbox),
    suffix: textOrNull(suffix),
  }
}
