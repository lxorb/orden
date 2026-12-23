import { withOrWithout, isRecord, Kept, KeptSwitch, KeptText, invoke, isDesktop } from '../../platform/src/api'

export interface Shell {
  id: string
  name: string
}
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
  private readonly shell = new KeptText('orden:terminal-shell', (text) => text ?? '')
  private readonly sized = new KeptText('orden:terminal-size', sizeOf, String)
  private readonly restores = new KeptSwitch('orden:terminal-restore', 'yes', 'no', true)
  private readonly themes = new KeptSwitch('orden:terminal-themed', 'yes', 'no', true)
  private readonly asks = new KeptSwitch('orden:terminal-ask-keys', 'yes', 'no', true)
  private readonly kept = new Kept('orden:terminal-keys', waysOf)
  get ways(): Record<string, Way> {
    return this.kept.value
  }
  get preferred(): string {
    return this.shell.value
  }
  get size(): number {
    return this.sized.value
  }
  get restoring(): boolean {
    return this.restores.on
  }
  get themed(): boolean {
    return this.themes.on
  }
  get asksFirst(): boolean {
    return this.asks.on
  }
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
    this.shell.change(() => id)
  }
  setSize(size: number) {
    this.sized.change(() => sizeOf(String(size)))
  }
  setWay(command: string, way: Way | null) {
    this.kept.change((ways) => withOrWithout(ways, command, way))
  }
  forgetWays() {
    this.kept.change(() => ({}))
  }
  setAsksFirst(on: boolean) {
    this.asks.set(on)
  }
  setThemed(on: boolean) {
    this.themes.set(on)
  }
  setRestoring(on: boolean) {
    this.restores.set(on)
    if (!on) void import('./history').then((one) => one.forgetHistories())
  }
}
export const shells = new Shells()
