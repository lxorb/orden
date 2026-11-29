import {
  heardElsewhere,
  withOrWithout,
  isRecord,
  keep,
  keepJson,
  stored,
  storedText,
  invoke,
  isDesktop,
} from '../../platform/src/api'

export interface Shell {
  id: string
  name: string
}
const SHELL_KEY = 'orden:terminal-shell'
const SIZE_KEY = 'orden:terminal-size'
const RESTORE_KEY = 'orden:terminal-restore'
const WAYS_KEY = 'orden:terminal-keys'
const THEMED_KEY = 'orden:terminal-themed'
const ASK_KEY = 'orden:terminal-ask-keys'
export type Way = 'app' | 'shell'
export function waysOf(value: unknown): Record<string, Way> {
  if (!isRecord(value)) return {}
  const ways: Record<string, Way> = {}
  for (const [command, way] of Object.entries(value)) {
    if (way === 'app' || way === 'shell') ways[command] = way
  }
  return ways
}
export const SIZES = { least: 9, most: 28, initial: 13 } as const
function sizeOf(value: unknown): number {
  const number = typeof value === 'string' ? Number(value) : NaN
  if (!Number.isFinite(number)) return SIZES.initial
  return Math.min(SIZES.most, Math.max(SIZES.least, Math.round(number)))
}
export function shellName(shell: Shell): string {
  return shell.id === 'cmd' ? 'Command Prompt' : shell.name
}
function readShells(value: unknown): Shell[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((one: unknown) => {
    if (typeof one !== 'object' || one === null) return []
    const { id, name } = one as { id?: unknown; name?: unknown }
    return typeof id === 'string' && typeof name === 'string' ? [{ id, name }] : []
  })
}
class Shells {
  list = $state.raw<Shell[]>([])
  preferred = $state(storedText(SHELL_KEY) ?? '')
  size = $state(sizeOf(storedText(SIZE_KEY)))
  restoring = $state(storedText(RESTORE_KEY) !== 'no')
  themed = $state(storedText(THEMED_KEY) !== 'no')
  ways = $state<Record<string, Way>>(waysOf(stored(WAYS_KEY)))
  asksFirst = $state(storedText(ASK_KEY) !== 'no')
  private asked: Promise<Shell[]> | null = null
  ask(): Promise<Shell[]> {
    if (!isDesktop) return Promise.resolve([])
    this.asked ??= invoke<unknown>('terminal_shells')
      .then((found) => {
        this.list = readShells(found)
        return this.list
      })
      .catch(() => {
        this.asked = null
        return []
      })
    return this.asked
  }
  get chosen(): Shell | undefined {
    return this.list.find((one) => one.id === this.preferred) ?? this.list[0]
  }
  choose(id: string) {
    this.preferred = id
    keep(SHELL_KEY, id)
  }
  setSize(size: number) {
    this.size = sizeOf(String(size))
    keep(SIZE_KEY, String(this.size))
  }
  setWay(command: string, way: Way | null) {
    this.ways = withOrWithout(this.ways, command, way)
    keepJson(WAYS_KEY, this.ways)
  }
  forgetWays() {
    this.ways = {}
    keepJson(WAYS_KEY, this.ways)
  }
  setAsksFirst(on: boolean) {
    this.asksFirst = on
    keep(ASK_KEY, on ? 'yes' : 'no')
  }
  setThemed(on: boolean) {
    this.themed = on
    keep(THEMED_KEY, on ? 'yes' : 'no')
  }
  setRestoring(on: boolean) {
    this.restoring = on
    keep(RESTORE_KEY, on ? 'yes' : 'no')
    if (!on) void import('./history').then((one) => one.forgetHistories())
  }
  heard() {
    this.preferred = storedText(SHELL_KEY) ?? ''
    this.size = sizeOf(storedText(SIZE_KEY))
    this.restoring = storedText(RESTORE_KEY) !== 'no'
    this.themed = storedText(THEMED_KEY) !== 'no'
    this.ways = waysOf(stored(WAYS_KEY))
    this.asksFirst = storedText(ASK_KEY) !== 'no'
  }
}
export const shells = new Shells()
heardElsewhere([SHELL_KEY, SIZE_KEY, RESTORE_KEY, WAYS_KEY, THEMED_KEY, ASK_KEY], () => shells.heard())
