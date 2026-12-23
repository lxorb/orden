import { plainWords } from '@orden/markdown/escapes'
import { isHtmlTarget } from '@orden/markdown/links'
import { unawaited } from '@orden/contracts'
import { log, invoke, isMarkdownPath, nameOf, opensFromOutside, takesHanded } from '../../platform/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { notices, workspace } from '../../workspace/src/api'
import { arrivalOf } from './arrival'
import { stemOf } from '@orden/markdown/shown'

export async function hearPdfs(): Promise<() => void> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  const stop = await getCurrentWindow().listen('orden://open-pdfs', () => void takePdfs())
  unawaited(takePdfs())
  return stop
}
const takePdfs = takesHanded('pdfs', (path) => showPdfs([path]))
export async function showPdfs(said: unknown) {
  if (!Array.isArray(said)) return
  for (const path of said) {
    if (typeof path === 'string' && isHtmlTarget(path)) await workspace.openEntry(path)
    else if (typeof path === 'string' && opensFromOutside(path)) await show(path)
    else log('warn', `pdf: a file handed over was not one: ${String(path)}`)
  }
}
async function show(handed: string) {
  const arrival = arrivalOf(handed, workspace.spaces, workspace.activeSpaceId, canWriteAt)
  const held = arrival?.kind === 'open' ? arrival.path : null
  if (arrival && arrival.spaceId !== workspace.activeSpaceId) await workspace.selectSpace(arrival.spaceId)
  if (/\.pdf$/i.test(handed)) {
    const same = held ?? (arrival?.kind === 'bring' ? await workspace.samePdfIn(handed, arrival.root) : null)
    await (same ? workspace.openPdf(same) : workspace.draftPdf(handed))
    return
  }
  const markdown = isMarkdownPath(handed)
  if (held && markdown) {
    await workspace.open(held)
    return
  }
  const bytes = await invoke<ArrayBuffer>('read_file', { path: handed }).catch(() => null)
  if (bytes === null) {
    const { unread } = await notices()
    unread.say(handed)
    return
  }
  const text = new TextDecoder().decode(bytes)
  workspace.openUnsaved('note', markdown ? text : plainWords(text), stemOf(nameOf(handed)))
}
