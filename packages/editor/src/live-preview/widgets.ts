import { calloutIconParts } from '@orden/markdown/callouts'
import { COPY_CODE } from '@orden/markdown/code'
import { OrdenWidget, type Place } from './widget'
import { EditorSelection } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { iconElement } from '../icon'
import { fenceCodeAt } from '../fence'
import { pressedByKey } from '../press'
import { isRunnableLanguage, runFence, runnableFenceAt } from '../run/door'
import { isAiLanguage } from '../ai/block'
import { aiFenceAt, aiRuns, askAiFence, stopAskAt } from '../ai/run'
import { later } from '../writing'

export class BulletWidget extends OrdenWidget {
  constructor(private readonly depth: number) {
    super()
  }
  override eq(other: BulletWidget) {
    return other.depth === this.depth
  }
  toDOM() {
    const dot = document.createElement('span')
    dot.className = 'orden-bullet'
    dot.dataset.depth = String(Math.min(this.depth, 2))
    return dot
  }
}
export class CheckboxWidget extends OrdenWidget {
  constructor(private readonly checked: boolean) {
    super()
  }
  override eq(other: CheckboxWidget) {
    return other.checked === this.checked
  }
  override updateDOM(dom: HTMLElement) {
    const box = dom.firstElementChild
    if (!(box instanceof HTMLInputElement)) return false
    box.checked = this.checked
    return true
  }
  toDOM(view: EditorView) {
    const holder = document.createElement('span')
    holder.className = 'orden-task-box'
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.className = 'orden-checkbox'
    box.checked = this.checked
    box.setAttribute('aria-label', 'Done')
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
      if (event.key !== ' ' && event.key !== 'Enter') return
      event.preventDefault()
      tick()
    })
    holder.append(box)
    return holder
  }
  override ignoreEvent() {
    return false
  }
}
const TASK_MARK = /^\[[ xX]\]$/
export class RuleWidget extends OrdenWidget {
  override eq() {
    return true
  }
  toDOM() {
    const rule = document.createElement('span')
    rule.className = 'orden-rule'
    return rule
  }
}
function calloutIcon(look: string | null): SVGElement | null {
  const parts = calloutIconParts(look)
  return parts ? iconElement(parts, 'callout-icon') : null
}
export class CalloutWidget extends OrdenWidget {
  constructor(
    private readonly type: string,
    private readonly look: string | null,
    private readonly name: string,
  ) {
    super()
  }
  override eq(other: CalloutWidget) {
    return other.type === this.type && other.look === this.look && other.name === this.name
  }
  toDOM() {
    const label = document.createElement('span')
    label.className = 'orden-callout-label'
    label.dataset.callout = this.type
    const icon = calloutIcon(this.look)
    if (icon) label.append(icon)
    if (this.name) {
      const word = document.createElement('span')
      word.textContent = this.name
      label.append(word)
    }
    return label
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
    super()
  }
  override eq(other: FenceHeaderWidget) {
    return (
      other.language === this.language &&
      other.caption === this.caption &&
      other.infoFrom - other.blockFrom === this.infoFrom - this.blockFrom &&
      other.infoTo - other.infoFrom === this.infoTo - this.infoFrom &&
      other.asking === this.asking
    )
  }
  toDOM(view: EditorView) {
    const bar = document.createElement('span')
    bar.className = 'orden-fence-header'
    bar.contentEditable = 'false'
    const block = this.place(view, bar, this.blockFrom)
    const info = this.place(view, bar, this.infoFrom)
    const row = document.createElement('span')
    row.className = 'orden-fence-row'
    bar.append(row)
    if (this.caption) {
      const said = document.createElement('span')
      said.className = 'orden-fence-caption'
      said.textContent = this.caption
      row.append(said)
    }
    const controls = document.createElement('span')
    controls.className = 'orden-fence-controls'
    row.append(controls)
    const label = document.createElement('button')
    label.className = 'orden-fence-language'
    label.type = 'button'
    label.title = 'Set the language'
    label.textContent = this.language || 'plain'
    if (!this.language) label.classList.add('orden-fence-unset')
    const edit = () => view.state.readOnly || this.editLanguage(view, label, bar, info.at)
    label.addEventListener('mousedown', (event) => {
      event.preventDefault()
      event.stopPropagation()
      edit()
    })
    pressedByKey(label, edit)
    controls.append(label)
    if (isRunnableLanguage(this.language)) controls.append(this.runButton(view, block))
    else if (isAiLanguage(this.language) && aiRuns()) controls.append(this.askButton(view, block))
    const copy = document.createElement('button')
    copy.className = 'orden-fence-copy'
    copy.type = 'button'
    copy.title = COPY_CODE.title
    copy.setAttribute('aria-label', COPY_CODE.label)
    const draw = (paths: string[]) => {
      copy.replaceChildren()
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('viewBox', COPY_CODE.box)
      for (const d of paths) {
        const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path')
        shape.setAttribute('d', d)
        svg.append(shape)
      }
      copy.append(svg)
    }
    draw(COPY_CODE.sheets)
    const take = () => {
      navigator.clipboard
        .writeText(fenceCodeAt(view.state, block.at))
        .then(() => {
          copy.classList.add('orden-fence-copied')
          copy.title = COPY_CODE.copied
          draw(COPY_CODE.tick)
          window.setTimeout(() => {
            copy.classList.remove('orden-fence-copied')
            copy.title = COPY_CODE.title
            draw(COPY_CODE.sheets)
          }, COPY_CODE.shownFor)
        })
        .catch(() => undefined)
    }
    copy.addEventListener('mousedown', (event) => {
      event.preventDefault()
      event.stopPropagation()
      take()
    })
    pressedByKey(copy, take)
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
    const button = document.createElement('button')
    button.className = 'orden-fence-run'
    button.type = 'button'
    button.title = title
    button.setAttribute('aria-label', spoken)
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 14 14')
    const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    shape.setAttribute('d', path)
    svg.append(shape)
    button.append(svg)
    button.addEventListener('mousedown', (event) => {
      event.preventDefault()
      event.stopPropagation()
      press()
    })
    pressedByKey(button, press)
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
    const field = document.createElement('input')
    field.className = 'orden-fence-language-input'
    field.value = this.language
    field.placeholder = 'language'
    field.spellcheck = false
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
  override ignoreEvent() {
    return true
  }
}
export class PageBreakWidget extends OrdenWidget {
  override eq() {
    return true
  }
  toDOM() {
    const rule = document.createElement('span')
    rule.className = 'orden-page-break'
    rule.dataset.label = 'page break'
    return rule
  }
}
export class EmojiWidget extends OrdenWidget {
  constructor(private readonly character: string) {
    super()
  }
  override eq(other: EmojiWidget) {
    return other.character === this.character
  }
  toDOM() {
    const span = document.createElement('span')
    span.className = 'orden-emoji'
    span.textContent = this.character
    return span
  }
}
