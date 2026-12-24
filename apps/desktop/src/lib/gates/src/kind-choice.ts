import { AccountOwed, type AccountSettings } from '../../accounts/src/api'
import { gated, hiddenKinds, type KindName } from './gates.svelte'
import { isRecord, isString, Kept } from '../../platform/src/api'

const OWED_KEY = 'orden:kinds-owed'
let owed: AccountOwed<'hiddenKinds' | 'developer'> | null = null
const owing = () =>
  (owed ??= new AccountOwed(OWED_KEY, ['hiddenKinds', 'developer'], take, (theirs) =>
    hiddenKinds.change(() => hiddenOf(theirs.hiddenKinds)),
  ))
const MOST_KINDS = 32
const KIND = /^[a-z][a-z-]{0,23}$/
function hiddenOf(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const words = value.filter((one): one is string => isString(one) && KIND.test(one))
  return [...new Set(words)].slice(0, MOST_KINDS)
}
export function turnedOff(kind: KindName): boolean {
  return !hiddenKinds.chosen(kind) && !hiddenKinds.offers(kind)
}
export function locked(kind: KindName): boolean {
  return hiddenKinds.offers(kind) && hiddenKinds.shown.length === 1
}
export function setKind(kind: KindName, on: boolean) {
  if (gated(kind) || on === hiddenKinds.chosen(kind)) return
  if (!on && (locked(kind) || !hiddenKinds.offers(kind))) return
  hide([kind], !on)
}
export function setWord(word: string, on: boolean) {
  if (on !== hiddenKinds.hidden.includes(word)) hide([word], on)
}
const CODING: readonly KindName[] = ['terminal', 'remote', 'online']
const MODES_KEY = 'orden:modes'
export function setCoding(on: boolean) {
  if (CODING.some((kind) => hiddenKinds.hidden.includes(kind) === on)) hide(CODING, !on)
}
export function forgetDeveloper() {
  const kept = new Kept(MODES_KEY, (saved) => saved)
  if (!isRecord(kept.now) || !('developer' in kept.now)) return
  const { developer, ...rest } = kept.now
  kept.change(() => rest)
  if (developer === false) setCoding(false)
}
function take({ hiddenKinds: theirs }: AccountSettings) {
  const taken = hiddenOf(theirs)
  if (theirs !== undefined && taken.join() !== hiddenKinds.hidden.join()) hiddenKinds.change(() => taken)
}
export function receive(remote: AccountSettings) {
  if (!owing().receive(remote)) return
  if (remote.hiddenKinds === undefined && hiddenKinds.hidden.length) share()
  if (remote.developer !== false) return
  setCoding(false)
  owing().send({ developer: true })
}
function hide(words: readonly string[], away: boolean) {
  hiddenKinds.change((hidden) => {
    const rest = hidden.filter((one) => !words.includes(one))
    return away ? [...rest, ...words] : rest
  })
  share()
}
function share() {
  const hidden = hiddenKinds.hidden
  owing().send({ hiddenKinds: hidden.length ? [...hidden] : null })
}
