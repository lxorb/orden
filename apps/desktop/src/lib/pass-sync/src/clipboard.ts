import { unawaited } from '@orden/contracts'
import { sha256Hex } from '@orden/pass/digest'
import { copyText } from '../../ui-controls/src/api'
import {
  forget,
  heardElsewhere,
  keep,
  type Later,
  log,
  secrets,
  storedText,
  whenQuiet,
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
const DUE = 'orden:pass-copied'
const COPIED = 'pass-copied'
const MARK = 4
const LONGEST = 2 ** 31 - 1
let copied: string | null = null
let later: Later | undefined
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
  later?.cancel()
  const due = storedText(DUE)
  if (due === null) return
  const wait = Number(due) - Date.now()
  if (wait > 0) {
    later = whenQuiet(() => unawaited(clearedWhenDue(clipboard, true)), Math.min(wait, LONGEST))
    later()
    return
  }
  const marks = await marksOwed()
  const now = await clipboard.read().then(sha256Hex, () => null)
  if (!marks.length || storedText(DUE) !== due || (now === null && !isOnTime)) return
  try {
    if (now === null || marks.some((mark) => now.startsWith(mark))) await clipboard.write('')
  } catch {
    return
  }
  if (storedText(DUE) !== due) return
  forget(DUE)
  await noted(null)
}
export async function copySecret(text: string, seconds: number, clipboard: Clipboard = system): Promise<boolean> {
  copied = sha256Hex(text)
  if (seconds > 0) keep(DUE, String(Date.now() + seconds * 1000))
  else forget(DUE)
  const [written] = await Promise.all([clipboard.write(text), noted(seconds > 0 ? copied.slice(0, MARK) : null)])
  await clearedWhenDue(clipboard)
  return written
}
export function startClearing(): void {
  const clear = () => unawaited(clearedWhenDue())
  heardElsewhere([DUE], clear)
  whenReached(clear)
  clear()
}
