import { pressLoaded } from '@orden/contracts'
import { downloadStarted } from '../../downloads/src/api'
import { invoke, isRecord, isString, opensFromOutside } from '../../platform/src/api'

type DownloadState = 'going' | 'done' | 'failed' | 'cancelled'
export interface Download {
  id: number
  tab: string
  url: string
  name: string
  path: string
  state: DownloadState
  received: number
  total: number | null
}
const STATES: readonly DownloadState[] = ['going', 'done', 'failed', 'cancelled']
export function readDownload(said: unknown): Download | null {
  if (!isRecord(said)) return null
  const { id, tab, url, name, path } = said
  const state = STATES.find((one) => one === said.state)
  if (typeof id !== 'number' || !isString(tab) || !isString(url) || !isString(name) || !isString(path) || !state) {
    return null
  }
  return {
    id,
    tab,
    url,
    name,
    path,
    state,
    received: typeof said.received === 'number' ? said.received : 0,
    total: typeof said.total === 'number' && said.total > 0 ? said.total : null,
  }
}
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
  heard(one: Download): boolean {
    if (this.stopped[one.id]) return false
    if (one.state === 'cancelled') this.stopped[one.id] = true
    const fresh = !this.list.some((each) => each.id === one.id)
    this.list = merged(this.list, one)
    if (fresh && one.state !== 'cancelled') downloadStarted(one.name, { tab: one.tab })
    return fresh
  }
  async load(): Promise<void> {
    const earlier = await invoke<unknown[]>('web_downloads').catch(() => [])
    const read = (Array.isArray(earlier) ? earlier : []).map(readDownload).filter((one) => one !== null)
    this.list = read
      .reduce((list, one) => (list.some((each) => each.id === one.id) ? list : [...list, one]), this.list)
      .sort((one, other) => one.id - other.id)
  }
  async open(one: Download): Promise<void> {
    const inOrden = opensFromOutside(one.path)
    try {
      await invoke('web_download_open', { id: one.id, withSystem: !inOrden })
    } catch {
      const { unread } = await (await import('../../workspace/src/api')).notices()
      unread.say(one.path)
      return
    }
    if (!inOrden) return
    const { showPdfs } = await pressLoaded(() => import('../../pdf/src/api').then((one) => one.handed()))
    await showPdfs([one.path])
  }
  async show(one: Download): Promise<void> {
    const { reveal } = await pressLoaded(() => import('../../files-out/src/api'))
    await reveal(one.path)
  }
  async cancel(id: number): Promise<void> {
    await invoke('web_download_cancel', { id }).catch(() => undefined)
  }
}
export const downloads = new Downloads()
