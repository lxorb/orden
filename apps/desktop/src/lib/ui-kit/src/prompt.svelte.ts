import type { FileMark } from '@orden/contracts'

interface Held {
  title: string
  until?: AbortSignal
}
interface Ask extends Held {
  value?: string
  placeholder?: string
  confirmLabel?: string
}
interface Confirm extends Held {
  detail?: string
  confirmLabel?: string
  danger?: boolean
  lands?: boolean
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
interface Choose extends Held {
  detail?: string
  options: Choice[]
}
interface Find extends Held {
  options: Choice[]
  placeholder?: string
}
interface Ticking {
  tick: string
}
const PLAIN = {
  mode: 'text' as 'text' | 'confirm' | 'choose' | 'find',
  options: [] as Choice[],
  title: '',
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
interface Answer {
  id: string
  ticked: boolean
}
interface Asked {
  shown: Partial<Shown>
  resolve: (answer: Answer | null) => void
}
class Prompt implements Shown {
  open = $state(false)
  mode = $state(PLAIN.mode)
  options = $state.raw(PLAIN.options)
  title = $state('')
  detail = $state('')
  value = $state('')
  placeholder = $state('')
  confirmLabel = $state('')
  danger = $state(false)
  lands = $state(false)
  tick = $state('')
  ticked = $state(false)
  private pending: Asked | null = null
  private waiting: Asked[] = []
  ask({ until, ...asked }: Ask): Promise<string | null> {
    return this.show({ mode: 'text', confirmLabel: 'Create', ...asked }, until).then((answer) => answer?.id ?? null)
  }
  confirm(options: Confirm): Promise<boolean> {
    return this.confirmTicking({ ...options, tick: '' }).then((answer) => answer !== null)
  }
  confirmTicking({ until, ...asked }: Confirm & Ticking): Promise<{ ticked: boolean } | null> {
    return this.show({ mode: 'confirm', confirmLabel: 'Confirm', ...asked }, until).then(
      (answer) => answer && { ticked: answer.ticked },
    )
  }
  choose(options: Choose): Promise<string | null> {
    return this.chooseTicking({ ...options, tick: '' }).then((answer) => answer?.id ?? null)
  }
  chooseTicking({ until, ...asked }: Choose & Ticking): Promise<Answer | null> {
    return this.show({ mode: 'choose', ...asked }, until)
  }
  find({ until, ...asked }: Find): Promise<string | null> {
    return this.show({ mode: 'find', ...asked }, until).then((answer) => answer?.id ?? null)
  }
  pick(id: string) {
    this.answer({ id, ticked: this.ticked })
  }
  private show(shown: Partial<Shown>, until?: AbortSignal): Promise<Answer | null> {
    if (until?.aborted) return Promise.resolve(null)
    return new Promise((resolve) => {
      const asked: Asked = { shown, resolve }
      this.waiting.push(asked)
      until?.addEventListener('abort', () => this.withdraw(asked), { once: true })
      if (!this.pending) this.next()
    })
  }
  private withdraw(asked: Asked) {
    if (this.pending === asked) {
      this.answer(null)
      return
    }
    const at = this.waiting.indexOf(asked)
    if (at < 0) return
    this.waiting.splice(at, 1)
    asked.resolve(null)
  }
  private next() {
    if (this.pending) return
    const up = this.waiting.shift()
    if (!up) return
    this.pending = up
    Object.assign(this, PLAIN, up.shown)
    this.open = true
  }
  private answer(answer: Answer | null) {
    const was = this.pending
    this.open = false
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
    for (const one of this.waiting.splice(0)) one.resolve(null)
    this.dismiss()
  }
}
export const prompt = new Prompt()
