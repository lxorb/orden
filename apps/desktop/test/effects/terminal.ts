import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { vi } from 'vitest'

export const written: string[] = []
let front: Terminal | null = null
vi.stubGlobal('matchMedia', () => ({
  matches: false,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
  addListener: () => undefined,
  removeListener: () => undefined,
}))
Object.defineProperty(document, 'fonts', { configurable: true, value: { load: () => Promise.resolve([]) } })
FitAddon.prototype.proposeDimensions = () => ({ cols: 80, rows: 24 })
const real = Object.create(null, Object.getOwnPropertyDescriptors(Terminal.prototype)) as Terminal
const seen = (one: Terminal) => (front = one)
Terminal.prototype.loadAddon = function (addon) {
  seen(this)
  real.loadAddon.call(this, addon)
}
Terminal.prototype.write = function (data, then) {
  if (typeof data === 'string') written.push(data)
  real.write.call(this, data, then)
}
export const typing = (data: string): void => front?.input(data)
const saying = (code: number, what: string): Promise<void> =>
  new Promise((done) => front?.write(`\x1b]${code};${what}\x07`, done))
export const titling = (title: string): Promise<void> => saying(0, title)
export const tmuxAnswers = (): Promise<void> => saying(7770, 'tmux')
