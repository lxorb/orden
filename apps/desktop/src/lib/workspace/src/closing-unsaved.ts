import type { Tab } from '../../documents/src/api'
import { hasWords, isDraft } from '../../documents/src/api'
import { services } from './services'
import type { Workspace } from './services'

export function unsavedAmong(closing: readonly Tab[], every: readonly Tab[]): Tab[] {
  const going = new Set(closing.map((one) => one.id))
  const seen = new Set<Tab['note']>()
  return closing.filter((tab) => {
    if (!isDraft(tab.note) || !hasWords(tab.note) || seen.has(tab.note)) return false
    seen.add(tab.note)
    return !every.some((other) => !going.has(other.id) && other.note === tab.note)
  })
}
type Unsaved = 'save' | 'discard' | 'keep'
type Closing = Pick<Workspace, 'tabs' | 'save'>
export async function mayLose(ws: Closing, closing: readonly Tab[], again: () => void): Promise<boolean> {
  const unsaved = unsavedAmong(closing, ws.tabs)
  const answer = await askUnsaved(unsaved)
  if (answer !== 'save') return answer === 'discard'
  const [only] = unsaved
  if (only && unsaved.length === 1) {
    services().askPlace(only.id, again)
    return false
  }
  const saved = await Promise.all(unsaved.map((tab) => ws.save(tab)))
  return saved.every((path) => path !== null)
}
async function askUnsaved(unsaved: readonly Tab[]): Promise<Unsaved> {
  const [only] = unsaved
  if (!only) return 'discard'
  const { prompt } = await import('../../ui-kit/src/api')
  const answer = await prompt.choose('names', {
    title: unsaved.length === 1 ? `Save changes to ${only.shown}?` : 'Save changes to these tabs?',
    options: [
      { id: 'keep', label: 'Cancel' },
      { id: 'discard', label: 'Don’t save' },
      { id: 'save', label: 'Save', primary: true },
    ],
  })
  return answer === 'save' || answer === 'discard' ? answer : 'keep'
}
