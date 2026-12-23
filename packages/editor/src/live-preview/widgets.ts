import { calloutIconParts } from '@orden/markdown/callouts'
import { COPY_CODE } from '@orden/markdown/code'
import { OrdenWidget, type Place } from './widget'
import { EditorSelection } from '@codemirror/state'
import { EditorView, runScopeHandlers } from '@codemirror/view'
import { copyWords } from '../clipboard'
import { element } from '../element'
import { glyph, iconElement } from '../icon'
import { fenceCodeAt } from '../fence'
import { pressed } from '../press'
import { isRunnableLanguage, runFence, runnableFenceAt } from '../run/door'
import { isAiLanguage } from '../ai/block'
import { aiFenceAt, aiRuns, askAiFence, stopAskAt } from '../ai/run'
import { later } from '../writing'

export class BulletWidget extends OrdenWidget {
  constructor(private readonly depth: number) {
    super(depth)
  }
  toDOM() {
    return element('span', 'orden-bullet', { 'data-depth': Math.min(this.depth, 2) })
  }
}
export class CheckboxWidget extends OrdenWidget {
  override readonly pressedThrough = true
  constructor(private readonly checked: boolean) {
    super(checked)
  }
  override updateDOM(dom: HTMLElement) {
    const box = dom.firstElementChild
    if (!(box instanceof HTMLInputElement)) return false
    box.checked = this.checked
    return true
  }
  toDOM(view: EditorView) {
    const box = element('input', 'orden-checkbox', { type: 'checkbox', 'aria-label': 'Done' })
    const holder = element('span', 'orden-task-box', {}, box)
    box.checked = this.checked
    const tick = () => {
      if (view.state.readOnly) return
      const from = view.posAtDOM(holder)
      const mark = view.state.sliceDoc(from, from + 3)
      if (!TASK_MARK.test(mark)) return
      view.dispatch({ changes: { from, to: from + 3, insert: /x/i.test(mark) ? '[ ]' : '[x]' } })
    }
    box.addEventListener('mousedown', (event) => {
      event.preventDefault()
      tick()
    })
    box.addEventListener('click', (event) => event.preventDefault())
    box.addEventListener('keydown', (event) => {
      const ticks = event.key === ' ' || event.key === 'Enter'
      if (ticks) tick()
      if (ticks || runScopeHandlers(view, event, 'box')) event.preventDefault()
    })
    return holder
  }
}
const TASK_MARK = /^\[[ xX]\]$/
export class RuleWidget extends OrdenWidget {
  toDOM() {
    return element('span', 'orden-rule')
  }
}
export class CalloutWidget extends OrdenWidget {
  constructor(
    private readonly type: string,
    private readonly look: string | null,
    private readonly name: string,
  ) {
    super(type, look, name)
  }
  toDOM() {
    const parts = calloutIconParts(this.look)
    const icon = parts ? [iconElement(parts, 'callout-icon')] : []
    const name = this.name ? [element('span', '', {}, this.name)] : []
    return element('span', 'orden-callout-label', { 'data-callout': this.type }, ...icon, ...name)
  }
}
export class FenceHeaderWidget extends OrdenWidget {
  constructor(
    private readonly language: string,
    private readonly caption: string,
    private readonly infoFrom: number,
    private readonly infoTo: number,
    private readonly blockFrom: number,
    private readonly asking = false,
  ) {
    super(language, caption, infoFrom - blockFrom, infoTo - infoFrom, asking)
  }
  toDOM(view: EditorView) {
    const controls = element('span', 'orden-fence-controls')
    const said = this.caption ? [element('span', 'orden-fence-caption', {}, this.caption)] : []
    const row = element('span', 'orden-fence-row', {}, ...said, controls)
    const bar = element('span', 'orden-fence-header', { contenteditable: 'false' }, row)
    const block = this.place(view, bar, this.blockFrom)
    const info = this.place(view, bar, this.infoFrom)
    const label = element(
      'button',
      this.language ? 'orden-fence-language' : 'orden-fence-language orden-fence-unset',
      { type: 'button', title: 'Set the language' },
      this.language || 'plain',
    )
    pressed(label, () => {
      if (!view.state.readOnly) this.editLanguage(view, label, bar, info.at)
    })
    controls.append(label)
    if (isRunnableLanguage(this.language)) controls.append(this.runButton(view, block))
    else if (isAiLanguage(this.language) && aiRuns()) controls.append(this.askButton(view, block))
    const copy = element('button', 'orden-fence-copy', { type: 'button', 'aria-label': COPY_CODE.label })
    const draw = (copied: boolean) => {
      copy.classList.toggle('orden-fence-copied', copied)
      copy.title = copied ? COPY_CODE.copied : COPY_CODE.title
      copy.replaceChildren(glyph(copied ? COPY_CODE.tick : COPY_CODE.sheets, COPY_CODE.box))
    }
    draw(false)
    pressed(copy, () => void copyWords(fenceCodeAt(view.state, block.at), draw))
    controls.append(copy)
    const over = (event: Event) => {
      const target = event.target
      const line = target instanceof Element ? target.closest('.cm-line') : null
      bar.classList.toggle('orden-fence-hover', !!line && FenceHeaderWidget.holds(bar, line))
    }
    const leave = () => bar.classList.remove('orden-fence-hover')
    view.contentDOM.addEventListener('mouseover', over)
    view.contentDOM.addEventListener('mouseleave', leave)
    this.onDestroy(bar, () => {
      view.contentDOM.removeEventListener('mouseover', over)
      view.contentDOM.removeEventListener('mouseleave', leave)
    })
    return bar
  }
  private static holds(bar: Element, line: Element): boolean {
    let current: Element | null = bar.closest('.cm-line')
    while (current?.classList.contains('orden-code')) {
      if (current === line) return true
      if (current.classList.contains('orden-code-close')) break
      current = current.nextElementSibling
    }
    return false
  }
  private glyphButton(title: string, spoken: string, path: string, press: () => void): HTMLElement {
    const button = element('button', 'orden-fence-run', { type: 'button', title, 'aria-label': spoken }, glyph([path]))
    pressed(button, press)
    return button
  }
  private runButton(view: EditorView, block: Place): HTMLElement {
    return this.glyphButton('Run', 'Run the code', 'M4 2.6l7 4.4-7 4.4z', () => {
      const fence = runnableFenceAt(view.state, block.at)
      if (fence) runFence(view, fence)
    })
  }
  private askButton(view: EditorView, block: Place): HTMLElement {
    if (this.asking) return this.glyphButton('Stop', 'Stop', 'M4 4h6v6H4z', () => stopAskAt(view, block.at))
    return this.glyphButton('Ask', 'Ask the model', 'M4 2.6l7 4.4-7 4.4z', () => {
      const fence = aiFenceAt(view.state, block.at)
      if (fence) askAiFence(view, fence)
    })
  }
  private editLanguage(view: EditorView, label: HTMLElement, dom: HTMLElement, infoFrom: number) {
    const infoTo = infoFrom + this.infoTo - this.infoFrom
    const field = element('input', 'orden-fence-language-input', { placeholder: 'language', spellcheck: 'false' })
    field.value = this.language
    const written = view.state.sliceDoc(infoFrom, infoTo)
    const opening = view.state.doc.lineAt(infoFrom)
    const ticked = view.state.sliceDoc(opening.from, infoFrom).trimEnd().endsWith('`')
    const land = later(view, EditorSelection.range(infoFrom, infoTo))
    let done = false
    const commit = () => {
      if (done) return
      done = true
      const next = field.value.replace(ticked ? /[\s`]+/g : /\s+/g, '')
      field.replaceWith(label)
      if (next === this.language) return
      queueMicrotask(() => {
        land((state) => {
          const { from, to } = state.selection.main
          return state.sliceDoc(from, to) === written ? { changes: { from, to, insert: next } } : null
        })
      })
    }
    field.addEventListener('keydown', (event) => {
      event.stopPropagation()
      if (event.key === 'Enter') field.blur()
      if (event.key === 'Escape') {
        field.value = this.language
        field.blur()
      }
    })
    field.addEventListener('blur', commit)
    this.onDestroy(dom, commit)
    label.replaceWith(field)
    field.focus()
    field.select()
  }
}
export class PageBreakWidget extends OrdenWidget {
  toDOM() {
    return element('span', 'orden-page-break', { 'data-label': 'page break' })
  }
}
export class EmojiWidget extends OrdenWidget {
  constructor(private readonly character: string) {
    super(character)
  }
  toDOM() {
    return element('span', 'orden-emoji', {}, this.character)
  }
}
