import { plainWords } from '@orden/markdown/escapes'
import { isHtmlTarget } from '@orden/markdown/links'
import { unawaited } from '@orden/contracts'
import { isLeaving } from '../../parting/src/api'
import { log, invoke, isMarkdownPath, nameOf, opensFromOutside } from '../../platform/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { notices, workspace } from '../../workspace/src/api'
import { arrivalOf } from './arrival'
import { stemOf } from '@orden/markdown/shown'

export async function hearPdfs(): Promise<() => void> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  const stop = await getCurrentWindow().listen('orden://open-pdfs', () => void takePdfs())
  await takePdfs()
  return stop
}
async function takePdfs() {
  if (!isLeaving()) unawaited(showPdfs(await invoke<unknown>('take_startup_pdfs').catch(() => [])))
}
export async function showPdfs(said: unknown) {
  if (!Array.isArray(said)) return
  for (const path of said) {
    if (typeof path === 'string' && /\.pdf$/i.test(path)) await showPdf(path)
    else if (typeof path === 'string' && isHtmlTarget(path)) await workspace.openEntry(path)
    else if (typeof path === 'string' && opensFromOutside(path)) await showText(path)
    else log('warn', `pdf: a file handed over was not one: ${String(path)}`)
  }
}
async function showPdf(handed: string) {
  const arrival = arrivalOf(handed, workspace.spaces, workspace.activeSpaceId, canWriteAt)
  if (arrival && arrival.spaceId !== workspace.activeSpaceId) {
    await workspace.selectSpace(arrival.spaceId)
  }
  if (arrival?.kind === 'open') {
    await workspace.openPdf(arrival.path)
    return
  }
  const same = arrival ? await workspace.samePdfIn(handed, arrival.root) : null
  if (same) await workspace.openPdf(same)
  else await workspace.draftPdf(handed)
}
async function showText(handed: string) {
  const arrival = arrivalOf(handed, workspace.spaces, workspace.activeSpaceId, canWriteAt)
  if (arrival && arrival.spaceId !== workspace.activeSpaceId) {
    await workspace.selectSpace(arrival.spaceId)
  }
  const markdown = isMarkdownPath(handed)
  if (arrival?.kind === 'open' && markdown) {
    await workspace.open(arrival.path)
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
