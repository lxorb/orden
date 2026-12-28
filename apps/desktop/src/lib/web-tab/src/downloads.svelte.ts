import { onceLoaded, pressLoaded } from '@orden/contracts'
import type { DownloadsDownload } from '../../crate/src/api'
import { downloadStarted } from '../../downloads/src/api'
import { invoke, opensFromOutside } from '../../platform/src/api'

const pdfs = onceLoaded(() => import('../../pdf/src/api').then((one) => one.handed()), 'pressed')
const filesOut = onceLoaded(() => import('../../files-out/src/api'))
export type Download = DownloadsDownload
export function merged(list: readonly Download[], one: Download): Download[] {
  if (one.state === 'cancelled') return list.filter((each) => each.id !== one.id)
  if (!list.some((each) => each.id === one.id)) return [...list, one]
  return list.map((each) => {
    if (each.id !== one.id) return each
    if (each.state !== 'going' && one.state === 'going') return each
    return one
  })
}
export function progressOf(list: readonly Download[]): number | 'unknown' | null {
  const going = list.filter((one) => one.state === 'going')
  if (going.length === 0) return null
  const sized = going.filter((one) => one.total !== null)
  const total = sized.reduce((sum, one) => sum + (one.total ?? 0), 0)
  if (total === 0) return 'unknown'
  const received = sized.reduce((sum, one) => sum + Math.min(one.received, one.total ?? 0), 0)
  return received / total
}
class Downloads {
  list = $state.raw<Download[]>([])
  private stopped: Record<number, true> = {}
  heard(one: Download, ours: boolean): boolean {
    if (this.stopped[one.id]) return false
    if (one.state === 'cancelled') this.stopped[one.id] = true
    const starts = ours && !this.list.some((each) => each.id === one.id)
    this.list = merged(this.list, one)
    if (starts && one.state !== 'cancelled') downloadStarted(one.name, { tab: one.tab })
    return starts
  }
  async load(): Promise<void> {
    const earlier = await invoke('web_downloads').catch(() => [])
    this.list = earlier
      .reduce((list, one) => (list.some((each) => each.id === one.id) ? list : [...list, one]), this.list)
      .sort((one, other) => one.id - other.id)
  }
  async open(one: Download): Promise<void> {
    const inOrden = opensFromOutside(one.path)
    try {
      await invoke('web_download_open', { id: one.id, withSystem: !inOrden })
    } catch {
      const { unread } = await import('../../workspace/src/api')
      unread.say(one.path)
      return
    }
    if (!inOrden) return
    const { showPdfs } = await pressLoaded(pdfs)
    await showPdfs([one.path])
  }
  async show(one: Download): Promise<void> {
    const { reveal } = await pressLoaded(filesOut)
    await reveal(one.path)
  }
  async cancel(id: number): Promise<void> {
    await invoke('web_download_cancel', { id }).catch(() => undefined)
  }
}
export const downloads = new Downloads()
