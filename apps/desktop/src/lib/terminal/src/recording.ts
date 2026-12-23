import { SerializeAddon } from '@xterm/addon-serialize'
import type { Terminal } from '@xterm/xterm'
import { whenQuiet } from '../../platform/src/api'
import { dropHistory, fitted, type History, keepHistory, type Place, shelveHistory } from './history'
import { shells } from './shells.svelte'

const QUIET = 2000
const FLOOD = 10_000
export class Recording {
  private whole = false
  private changed = false
  private retelling = 0
  private readonly serializing = new SerializeAddon()
  private readonly resting = whenQuiet(() => this.keep(), QUIET, FLOOD)
  constructor(
    private readonly term: Terminal,
    private readonly place: () => Place,
  ) {
    term.loadAddon(this.serializing)
  }
  get retold(): boolean {
    return this.retelling > 0
  }
  begins(whole: boolean) {
    this.whole = whole
  }
  heard() {
    this.whole = true
    this.printed()
  }
  retell(screen: string, drawn: () => void) {
    this.retelling += 1
    this.term.write(screen, () => {
      this.retelling -= 1
      this.whole = true
      drawn()
    })
  }
  printed() {
    this.changed = true
    this.resting()
  }
  keep() {
    this.resting.cancel()
    if (!this.changed || !this.settled || !shells.restoring) return
    const history = this.snapshot()
    if (!history) return
    this.changed = false
    if (history.text) keepHistory(this.place(), history)
    else dropHistory(this.place(), null)
  }
  close() {
    this.resting.cancel()
    if (this.settled || !shells.restoring) dropHistory(this.place(), shells.restoring ? this.snapshot() : null)
    else shelveHistory(this.place())
  }
  private get settled(): boolean {
    return this.whole && !this.retold
  }
  private snapshot(): History | null {
    const { cols, rows, buffer } = this.term
    const text = fitted((lines) =>
      this.serializing.serialize({ scrollback: lines, excludeModes: true, excludeAltBuffer: true }),
    )
    if (text === null || (!text && buffer.active.type === 'alternate')) return null
    return { cols, rows, at: Date.now(), text }
  }
}
