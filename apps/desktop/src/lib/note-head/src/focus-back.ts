import { tick } from 'svelte'
import { pageLock } from '../../page-lock/src/api'
import { views } from '../../panes/src/api'

const typing = new Set<string>()
export const typedIn = (paneId: string): boolean => views.of(paneId)?.hasFocus ?? false
export async function handBack(paneId: string): Promise<void> {
  await tick()
  requestAnimationFrame(() => {
    const view = views.of(paneId)
    if (view?.contentDOM.isContentEditable) view.focus()
  })
}
export function lockKeeping(path: string, typed: boolean): void {
  if (typed) typing.add(path)
  else typing.delete(path)
  pageLock.lock(path)
}
export async function unlockKeeping(
  path: string,
  paneId: string,
  how: { ask?: boolean; now?: boolean } = {},
): Promise<void> {
  if (!(await pageLock.unlock(path, { ask: how.ask ?? false })) || how.now === false || !typing.delete(path)) return
  await handBack(paneId)
}
export function menuLeft(path: string, paneId: string, typed: boolean): void {
  if (typing.delete(path) || typed) void handBack(paneId)
}
