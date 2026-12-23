import { withOrWithout, isRecord, Kept } from '../../platform/src/api'
import { originKey } from '@orden/scan/web-address'

export const ASKS = [
  'camera',
  'microphone',
  'location',
  'notifications',
  'clipboard',
  'sensors',
  'downloads',
  'fonts',
  'midi',
  'windows',
  'screen',
  'pointer',
  'files',
  'media-keys',
] as const
export type Ask = (typeof ASKS)[number]
export const ASK_NAMES: Record<Ask, string> = {
  camera: 'Camera',
  microphone: 'Microphone',
  location: 'Location',
  notifications: 'Notifications',
  clipboard: 'Clipboard',
  sensors: 'Motion sensors',
  downloads: 'Automatic downloads',
  fonts: 'Fonts',
  midi: 'MIDI devices',
  windows: 'Window management',
  screen: 'Screen sharing',
  pointer: 'Pointer lock',
  files: 'Files and folders',
  'media-keys': 'Protected content',
}
type Answer = 'allow' | 'block'
function isAsk(value: string): value is Ask {
  return ASKS.some((one) => one === value)
}
function isAnswer(value: unknown): value is Answer {
  return value === 'allow' || value === 'block'
}
export function siteOf(url: string | null): string {
  return url === null ? '' : originKey(url)
}
type Table = Record<string, Partial<Record<Ask, Answer>>>
function readTable(read: unknown): Table {
  if (!isRecord(read)) return {}
  const out: Table = {}
  for (const [site, value] of Object.entries(read)) {
    if (!isRecord(value)) continue
    const said: Partial<Record<Ask, Answer>> = {}
    for (const [kind, answer] of Object.entries(value)) {
      if (isAsk(kind) && isAnswer(answer)) said[kind] = answer
    }
    if (Object.keys(said).length) out[site] = said
  }
  return out
}
class Grants {
  private readonly kept = new Kept('orden:web-grants', readTable)
  private privately = $state.raw<Table>({})
  of(site: string, privately = false): Partial<Record<Ask, Answer>> {
    const by = this.kept.value
    if (!privately) return by[site] ?? {}
    const blocked = Object.entries(by[site] ?? {}).filter(([, said]) => said === 'block')
    return { ...Object.fromEntries(blocked), ...this.privately[site] }
  }
  said(site: string, ask: Ask, privately = false): Answer | null {
    return this.of(site, privately)[ask] ?? null
  }
  remember(site: string, ask: Ask, answer: Answer | null, privately = false) {
    if (!site) return
    this.change(privately, (all) => {
      const said = withOrWithout<Answer>(all[site] ?? {}, ask, answer)
      return withOrWithout(all, site, Object.keys(said).length ? said : null)
    })
  }
  private change(privately: boolean, make: (all: Table) => Table) {
    if (privately) this.privately = make(this.privately)
    else this.kept.change(make)
  }
  leftPrivate() {
    this.privately = {}
  }
  forget(site: string, privately = false) {
    this.change(privately, (all) => withOrWithout<Table[string]>(all, site, null))
  }
}
export const grants = new Grants()
