import { type Transaction, type EditorState, type Range, StateEffect, StateField } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView } from '@codemirror/view'
import { element } from '../element'
import { opensFence } from '../fence'
import { glyph } from '../icon'
import { pressed } from '../press'
import { OrdenWidget, roomFor } from '../live-preview/widget'
import type { RunLine } from './protocol'

export type RunStatus = 'running' | 'done' | 'stopped' | 'timeout'
export const MAX_RUN_LINES = 500
export interface RunPanel {
  readonly run: number
  readonly from: number
  readonly to: number
  readonly status: RunStatus
  readonly lines: readonly RunLine[]
  readonly startedAt: number
  readonly elapsed: number
  readonly truncated: boolean
}
export const openRun = StateEffect.define<{
  run: number
  from: number
  to: number
  startedAt: number
}>()
export const addRunLines = StateEffect.define<{ run: number; lines: readonly RunLine[] }>()
export const closeRun = StateEffect.define<{ run: number; status: RunStatus; elapsed: number }>()
export const dropRun = StateEffect.define<number>()
function mapPanels(panels: readonly RunPanel[], transaction: Transaction): RunPanel[] {
  const out: RunPanel[] = []
  const changes = transaction.changes
  for (const panel of panels) {
    if (changes.touchesRange(panel.from, panel.to) === 'cover') continue
    const from = transaction.state.doc.lineAt(changes.mapPos(panel.from, 1)).from
    const to = changes.mapPos(panel.to, -1)
    if (to <= from) continue
    out.push({ ...panel, from, to })
  }
  return out
}
function stillFenced(state: EditorState, panel: RunPanel): boolean {
  if (panel.from > state.doc.length) return false
  return opensFence(state.doc.lineAt(panel.from).text)
}
function applyEffect(panels: readonly RunPanel[], effect: StateEffect<unknown>): RunPanel[] | null {
  if (effect.is(openRun)) {
    const { run, from, to, startedAt } = effect.value
    const others = panels.filter((panel) => panel.from !== from)
    return [...others, { run, from, to, status: 'running', lines: [], startedAt, elapsed: 0, truncated: false }]
  }
  if (effect.is(addRunLines)) {
    const { run, lines } = effect.value
    return panels.map((panel) => {
      if (panel.run !== run) return panel
      const room = MAX_RUN_LINES - panel.lines.length
      if (room <= 0) return panel.truncated ? panel : { ...panel, truncated: true }
      return {
        ...panel,
        lines: [...panel.lines, ...lines.slice(0, room)],
        truncated: panel.truncated || lines.length > room,
      }
    })
  }
  if (effect.is(closeRun)) {
    const { run, status, elapsed } = effect.value
    return panels.map((panel) =>
      panel.run === run && panel.status === 'running' ? { ...panel, status, elapsed } : panel,
    )
  }
  if (effect.is(dropRun)) return panels.filter((panel) => panel.run !== effect.value)
  return null
}
export const runPanels = StateField.define<readonly RunPanel[]>({
  create: () => [],
  update(value, transaction) {
    let panels = value
    if (transaction.docChanged) {
      panels = mapPanels(panels, transaction).filter((panel) => stillFenced(transaction.state, panel))
    }
    for (const effect of transaction.effects) {
      const next = applyEffect(panels, effect)
      if (next) panels = next
    }
    return panels
  },
  provide: (field) => EditorView.decorations.compute([field], (state) => runDecorations(state, state.field(field))),
})
function runDecorations(state: EditorState, panels: readonly RunPanel[]): DecorationSet {
  const ranges: Range<Decoration>[] = []
  for (const panel of panels) {
    const line = state.doc.lineAt(Math.min(panel.to, state.doc.length))
    ranges.push(Decoration.widget({ widget: new RunPanelWidget(panel), block: true, side: 1 }).range(line.to))
  }
  return Decoration.set(ranges, true)
}
export function formatElapsed(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`
}
class RunPanelWidget extends OrdenWidget {
  constructor(private readonly panel: RunPanel) {
    super(panel.run, panel.status, panel.elapsed, panel.truncated, panel.lines.length)
  }
  toDOM(view: EditorView) {
    const panel = this.panel
    const time = element('span', 'orden-run-time')
    const bar = element('div', 'orden-run-bar', {}, element('span', 'orden-run-state', {}, this.stateText()), time)
    const output = element('div', 'orden-run-output')
    const attributes = { 'data-status': panel.status, contenteditable: 'false' }
    const room = roomFor(element('div', 'orden-run-panel', attributes, bar, output))
    const tick = () => {
      time.textContent = formatElapsed(panel.status === 'running' ? Date.now() - panel.startedAt : panel.elapsed)
    }
    tick()
    if (panel.status === 'running') {
      const ticker = window.setInterval(tick, 100)
      this.onDestroy(room, () => window.clearInterval(ticker))
      const stop = element('button', 'orden-run-stop', { type: 'button' }, 'Stop')
      pressed(stop, () => {
        const elapsed = Date.now() - panel.startedAt
        view.dispatch({ effects: closeRun.of({ run: panel.run, status: 'stopped', elapsed }) })
      })
      bar.append(stop)
    }
    const dismiss = element(
      'button',
      'orden-run-dismiss',
      { type: 'button', title: 'Dismiss', 'aria-label': 'Dismiss' },
      glyph(['M4 4l6 6', 'M10 4l-6 6']),
    )
    pressed(dismiss, () => view.dispatch({ effects: dropRun.of(panel.run) }))
    bar.append(dismiss)
    for (const { level, text } of panel.lines) {
      const tag = level === 'result' ? [element('span', 'orden-run-tag', {}, 'Result')] : []
      output.append(element('div', 'orden-run-line', { 'data-level': level }, ...tag, text))
    }
    if (panel.truncated)
      output.append(element('div', 'orden-run-note', {}, `Only the first ${MAX_RUN_LINES} lines are kept`))
    return room
  }
  private stateText(): string {
    const panel = this.panel
    if (panel.status === 'running') return 'Running…'
    if (panel.status === 'stopped') return 'Stopped'
    if (panel.status === 'timeout') return `Timed out after ${Math.round(panel.elapsed / 1000)} s`
    return ''
  }
}
