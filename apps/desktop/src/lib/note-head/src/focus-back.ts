import { tick } from 'svelte'
import { pageLock } from '../../page-lock/src/api'
import { views } from '../../panes/src/api'

const typing = new Set<string>()
export function lockKeeping(path: string, typed: boolean): void {
  if (typed) typing.add(path)
  else typing.delete(path)
  pageLock.lock(path)
}
export async function caretBack(path: string, paneId: string, typed = false): Promise<void> {
  if (!typing.delete(path) && !typed) return
  await tick()
  requestAnimationFrame(() => {
    const view = views.of(paneId)
    if (view?.contentDOM.isContentEditable) view.focus()
  })
}
