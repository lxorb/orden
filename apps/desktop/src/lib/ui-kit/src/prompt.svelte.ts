import type { FileMark, Source } from '@orden/contracts'
import { untrack } from 'svelte'
import { unturned } from '../../platform/src/api'
import { asking, opened, readable, stands } from './backstack.svelte'

interface Held {
  title: string
}
interface Choice {
  id: string
  label: string
  primary?: boolean
  danger?: boolean
  mark?: FileMark
  lands?: boolean
  space?: { id: string | null; name: string }
  picture?: string
}
const PLAIN = {
  mode: 'text' as 'text' | 'confirm' | 'choose' | 'find',
  options: [] as Choice[],
  title: '',
  tip: '',
  detail: '',
  value: '',
  placeholder: '',
  confirmLabel: '',
  danger: false,
  lands: false,
  tick: '',
  ticked: false,
}
type Shown = typeof PLAIN
type Ask = Held & Partial<Pick<Shown, 'value' | 'placeholder' | 'confirmLabel'>>
type Confirm = Held & Partial<Pick<Shown, 'tip' | 'detail' | 'confirmLabel' | 'danger' | 'lands'>>
type Choose = Held & { options: Choice[]; detail?: string }
type Find = Held & { options: Choice[]; placeholder?: string }
interface Answer {
  id: string
  ticked: boolean
}
interface Asked {
  source: Source
  shown: Partial<Shown>
  back?: true
  resolve: (answer: Answer | null) => void
}
class Prompt implements Shown {
  mode = $state(PLAIN.mode)
  options = $state.raw(PLAIN.options)
  title = $state('')
  tip = $state('')
  detail = $state('')
  value = $state('')
  placeholder = $state('')
  confirmLabel = $state('')
  danger = $state(false)
  lands = $state(false)
  tick = $state('')
  ticked = $state(false)
  private pending = $state.raw<Asked | null>(null)
  private waiting = $state.raw<readonly Asked[]>([])
  get open() {
    return this.pending !== null
  }
  ask(source: Source, asked: Ask): Promise<string | null> {
    return this.show(source, { mode: 'text', confirmLabel: 'Create', ...asked }).then((answer) => answer?.id ?? null)
  }
  confirm(source: Source, options: Confirm): Promise<boolean> {
    return this.confirmTicking(source, { ...options, tick: '' }).then((answer) => answer !== null)
  }
  confirmTicking(source: Source, asked: Confirm & { tick: string }): Promise<{ ticked: boolean } | null> {
    return this.show(source, { mode: 'confirm', confirmLabel: 'Confirm', ...asked }).then(
      (answer) => answer && { ticked: answer.ticked },
    )
  }
  choose(source: Source, options: Choose): Promise<string | null> {
    return this.chooseTicking(source, { ...options, tick: '' }).then((answer) => answer?.id ?? null)
  }
  chooseTicking(source: Source, asked: Choose & { tick: string }): Promise<Answer | null> {
    return this.show(source, { mode: 'choose', ...asked })
  }
  find(source: Source, asked: Find): Promise<string | null> {
    return this.show(source, { mode: 'find', ...asked }).then((answer) => answer?.id ?? null)
  }
  pick(id: string) {
    this.answer({ id, ticked: this.ticked })
  }
  private show(source: Source, asked: Partial<Shown>): Promise<Answer | null> {
    const { title = '', tip = '', detail = '' } = asked
    const shown = { ...asked, title: unturned(title), tip: unturned(tip), detail: unturned(detail) }
    return new Promise((resolve) => {
      const left = stands(source, () => this.drop(one))
      const one: Asked = {
        source,
        shown,
        resolve: (answer) => {
          left()
          resolve(answer)
        },
      }
      this.waiting = [...this.waiting, one]
      this.next()
    })
  }
  private next() {
    if (this.pending) return
    const up = this.waiting.find((one) => readable(one.source))
    if (!up) return
    this.waiting = this.waiting.filter((one) => one !== up)
    Object.assign(this, PLAIN, up.shown)
    this.pending = up
    asking(up.source)
  }
  private drop(gone: Asked) {
    this.waiting = this.waiting.filter((one) => one !== gone)
    if (this.pending === gone) this.pending = null
    gone.resolve(null)
  }
  settle() {
    const was = this.pending
    const may = [was, ...this.waiting].map((one) => !one || readable(one.source))
    untrack(() => {
      if (was && !may[0]) {
        const { value, ticked } = this
        this.pending = null
        Object.assign(was, { shown: { ...was.shown, value, ticked }, back: true })
        this.waiting = [was, ...this.waiting]
      }
      for (const one of this.waiting) if (one.back && readable(one.source) && !opened(one.source)) this.drop(one)
      this.next()
    })
  }
  private answer(answer: Answer | null) {
    const was = this.pending
    this.pending = null
    was?.resolve(answer)
    if (this.waiting.length) queueMicrotask(() => this.next())
  }
  submit() {
    const typed = this.value.trim()
    if (this.mode === 'confirm' || (this.mode === 'text' && typed)) this.pick(typed)
  }
  dismiss() {
    this.answer(null)
  }
  dismissAll() {
    const { waiting } = this
    this.waiting = []
    for (const one of waiting) one.resolve(null)
    this.dismiss()
  }
}
export const prompt = new Prompt()
$effect.root(() => {
  $effect(() => prompt.settle())
})
