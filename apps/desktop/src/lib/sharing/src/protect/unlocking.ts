import { mount, unmount } from 'svelte'
import { busy, prompt } from '../../../ui-kit/src/api'
import { nameOf, samePath } from '../../../platform/src/api'
import { deviceCan, deviceName, deviceSays, hashPassword, matches, unlocks, protection } from '../../../protect/src/api'
import PasswordSheet from './PasswordSheet.svelte'
import type { Way } from '../../../protect/src/api'
import { heldOver, NOTE } from './entries'

function asked(choosing: boolean, title: string, check: (typed: string) => Promise<boolean>): Promise<string | null> {
  return new Promise((resolve) => {
    const sheet = mount(PasswordSheet, {
      target: document.body,
      props: {
        choosing,
        title,
        check,
        onanswer: (typed: string | null) => {
          resolve(typed)
          setTimeout(() => void unmount(sheet, { outro: true }), 0)
        },
      },
    })
  })
}
async function passwordOpens(path: string, typed: string): Promise<boolean> {
  const kept = protection.passwordFor(path)
  return kept !== null && (await matches(typed, kept))
}
const anything = () => Promise.resolve(true)
const ownerSays = () => busy.run(`Waiting for ${deviceName()}…`, () => deviceSays('Unlock what you protected in Orden'))
const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
const couldNotAsk = (error: unknown) => busy.failed(`${deviceName()} could not be asked: ${reasonOf(error)}`)
const turnedAway = () => busy.failed(`${deviceName()} did not confirm it was you`)
async function ownerOpens(): Promise<boolean | null> {
  try {
    if (await ownerSays()) return true
    turnedAway()
    return false
  } catch (error) {
    couldNotAsk(error)
    return null
  }
}
export async function unlockAt(path: string, typed: string): Promise<boolean> {
  if (!(await passwordOpens(path, typed))) return false
  unlocks.unlock(protection.covering(path))
  return true
}
export async function unlockByDevice(path: string): Promise<boolean> {
  if ((await ownerOpens()) !== true) return false
  unlocks.unlock(protection.covering(path))
  return true
}
export function openedWithin(path: string): boolean {
  return unlocks.stillProven(protection.covering(path))
}
async function opened(path: string): Promise<boolean> {
  const locks = protection.covering(path)
  if (!unlocks.shut(locks)) return true
  const open =
    ((await deviceCan()) && (await ownerOpens()) === true) ||
    (protection.passwordFor(path) !== null &&
      (await asked(false, 'Unlock', (typed) => passwordOpens(path, typed))) !== null)
  if (open) unlocks.unlock(locks)
  return open
}
const othersLocks = () => busy.failed("This space's locks belong to another account")
async function wayFor(root: string): Promise<Way | null> {
  const mayPassword = protection.passwordMayLock(root)
  if (await deviceCan()) {
    if (!mayPassword) {
      const said = await ownerOpens()
      return said ? 'device' : null
    }
    const picked = await prompt.choose({
      title: 'Protect with',
      detail: 'Protected, not encrypted: this only keeps it from being opened by accident.',
      options: [
        { id: 'device', label: deviceName(), primary: true },
        { id: 'password', label: 'Password' },
      ],
    })
    if (picked === null) return null
    if (picked === 'device') {
      const said = await ownerOpens()
      if (said !== null) return said ? 'device' : null
    }
  }
  if (!mayPassword) {
    othersLocks()
    return null
  }
  if (protection.password) return 'password'
  const chosen = await asked(true, 'Choose a password', anything)
  if (chosen === null) return null
  protection.setPassword(await hashPassword(chosen))
  return 'password'
}
const cannotProtect = (error: unknown) => busy.failed(`That could not be protected: ${reasonOf(error)}`)
export async function protect(root: string, path: string): Promise<void> {
  if (samePath(root, path) || !NOTE.test(path)) return
  const way = await wayFor(root).catch((error: unknown) => {
    cannotProtect(error)
    return null
  })
  if (way === null) return
  protection.set(root, path, way)
  const own = protection.own(root, path)
  if (own) unlocks.unlock([own])
}
function wholeAsked(keys: readonly string[]): Promise<boolean> {
  const space = keys.includes('')
  const folder = nameOf(keys.find((one) => one !== '') ?? '')
  return prompt.confirm({
    title: space ? 'Remove protection from the whole space?' : `Remove protection from “${folder}”?`,
    detail: space
      ? 'This note is protected because its whole space was. Removing it unprotects every note in the space.'
      : `This note is protected because the folder “${folder}” was. Removing it unprotects every note in that folder.`,
    confirmLabel: 'Remove protection',
  })
}
export async function unprotect(root: string, path: string): Promise<void> {
  if (!(await opened(path))) return
  const own = protection.own(root, path)
  const keys = heldOver(root, path)
  const wide = keys.filter((key) => key !== own?.key)
  if (wide.length && !(await wholeAsked(wide))) return
  protection.unkeyed(root, keys)
}
