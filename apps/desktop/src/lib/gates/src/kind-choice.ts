import { AccountOwed, type AccountSettings } from '../../accounts/src/api'
import { chosenOn, gated, hiddenKinds, type KindName, kindsHere, shownOf } from './gates.svelte'
import { isRecord, isString, Kept } from '../../platform/src/api'

const OWED_KEY = 'orden:kinds-owed'
let owed: AccountOwed | null = null
const owing = () =>
  (owed ??= new AccountOwed(OWED_KEY, take, (theirs) => hiddenKinds.change(() => hiddenOf(theirs.hiddenKinds))))
const MOST_KINDS = 32
const KIND = /^[a-z][a-z-]{0,23}$/
export function hiddenOf(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const words = value.filter((one): one is string => isString(one) && KIND.test(one))
  return [...new Set(words)].slice(0, MOST_KINDS)
}
export function mayHide(kind: KindName, here: readonly KindName[], hidden: readonly string[]) {
  const shown = shownOf(here, hidden)
  return shown.includes(kind) && shown.length > 1
}
export function turnedOff(kind: KindName): boolean {
  return !chosenOn(kind, hiddenKinds.hidden) && !hiddenKinds.offers(kind)
}
export function locked(kind: KindName): boolean {
  return hiddenKinds.offers(kind) && !mayHide(kind, kindsHere(), hiddenKinds.hidden)
}
export function setKind(kind: KindName, on: boolean) {
  const hidden = hiddenKinds.hidden
  if (gated(kind) || on === chosenOn(kind, hidden)) return
  if (!on && !mayHide(kind, kindsHere(), hidden)) return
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
  owing().follows()
  if (owing().standing) {
    share()
    return
  }
  if (remote.hiddenKinds === undefined && hiddenKinds.hidden.length) share()
  else take(remote)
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
