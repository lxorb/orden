import { unawaited } from '@orden/contracts'
import { sha256Hex } from '@orden/pass/digest'
import { copyText } from '../../ui-controls/src/api'
import {
  forget,
  heardElsewhere,
  keep,
  log,
  oncePassed,
  secrets,
  sinceKept,
  storedText,
  whenReached,
} from '../../platform/src/api'

export interface Clipboard {
  read(): Promise<string>
  write(text: string): Promise<boolean>
}
const system: Clipboard = {
  read: () => navigator.clipboard.readText(),
  write: (text) => (text ? copyText(text) : navigator.clipboard.writeText('').then(() => true)),
}
const COPY = 'orden:pass-copied'
const sinceCopied = sinceKept(() => storedText(COPY))
const COPIED = 'pass-copied'
const MARK = 4
let copied: string | null = null
let rest = (): void => undefined
export function isPassSecret(text: string): boolean {
  return copied !== null && text !== '' && sha256Hex(text) === copied
}
async function noted(mark: string | null): Promise<void> {
  try {
    const { secretsGuarded, writeSecret, forgetSecret } = await secrets()
    if (secretsGuarded()) await (mark === null ? forgetSecret(COPIED) : writeSecret(COPIED, mark))
  } catch (error) {
    log('warn', `pass: what was copied is not noted: ${String(error)}`)
  }
}
async function marksOwed(): Promise<string[]> {
  const { secretsGuarded, readSecret } = await secrets()
  const kept = secretsGuarded() ? await readSecret(COPIED).catch(() => null) : null
  return [kept, copied].filter((one) => one !== null)
}
export async function clearedWhenDue(clipboard: Clipboard = system, isOnTime = false): Promise<void> {
  rest()
  const copy = storedText(COPY)
  if (copy === null) return
  const [, seconds = 0] = copy.split(' ')
  const left = Number(seconds) * 1000 - sinceCopied()
  if (left > 0) {
    rest = oncePassed(left, () => unawaited(clearedWhenDue(clipboard, true)))
    return
  }
  const marks = await marksOwed()
  const now = await clipboard.read().then(sha256Hex, () => null)
  if (!marks.length || storedText(COPY) !== copy || (now === null && !isOnTime)) return
  try {
    if (now === null || marks.some((mark) => now.startsWith(mark))) await clipboard.write('')
  } catch {
    return
  }
  if (storedText(COPY) !== copy) return
  forget(COPY)
  await noted(null)
}
export async function copySecret(text: string, seconds: number, clipboard: Clipboard = system): Promise<boolean> {
  copied = sha256Hex(text)
  if (seconds > 0) keep(COPY, `${String(Date.now())} ${String(seconds)}`)
  else forget(COPY)
  const [written] = await Promise.all([clipboard.write(text), noted(seconds > 0 ? copied.slice(0, MARK) : null)])
  await clearedWhenDue(clipboard)
  return written
}
export function startClearing(): void {
  const clear = () => unawaited(clearedWhenDue())
  heardElsewhere([COPY], clear)
  whenReached(clear)
  clear()
}
