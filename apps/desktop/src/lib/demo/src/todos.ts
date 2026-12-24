import { addTask, tickTask, todos } from '../../tasks-model/src/api'
import { baseOpening } from '../../views/src/api'
import { box, Carried, fill, frame, nudged, phone, rest, shown, stepOf, stepper, until, type LoopScene } from './kit'
import { keysOf, type Move, PAUSE, typedAt } from './motion'
import { boxOf, type Pointer } from './pointer'

const KEPT = [
  'Frame samples from the shop #launch p1',
  'Ride test with Mara #launch p2',
  'Photos of all three colours #press p2',
  'Quotes from Mara and Jonas #press p3',
  'Shop window sketch #shop p3',
  'Order lights for the window #shop',
]
const TITLE = 'Send the kit to three city blogs'
const MORE = ' on Monday'
const LABEL = 'blogs'
const LIFTED = 'background:var(--orden-surface, Canvas);border-radius:10px;box-shadow:0 14px 34px rgb(0 0 0 / 0.3)'
const ADDER = '[data-todos-add]'
const EDITOR = '[data-todo-editor]'
const NAME = `${EDITOR} input[aria-label="Title"]`
const LABELS = `${EDITOR} input[aria-label="Add label"]`
const CLOSE = `${EDITOR} button[aria-label="Close"]`
const field = (selector: string) => document.querySelector<HTMLInputElement>(selector)
const press = (selector: string) => document.querySelector<HTMLElement>(selector)?.click()
export function todosScene(you: Pointer): LoopScene {
  const line = `${TITLE} #press${phone() ? ' p1' : ''}`
  const add = keysOf(line, 41)
  const more = keysOf(MORE, 42)
  const label = keysOf(LABEL, 43)
  const entered = 2500 + add.took + 450
  const opened = entered + 1500
  const title = opened + 1300
  const titling = title + PAUSE + 300
  const titled = titling + more.took + 400
  const labels = titled + 1100
  const labelling = labels + PAUSE + 300
  const labelled = labelling + label.took + 450
  const closed = labelled + 1100
  const lifted = closed + 1300
  const dropped = lifted + PAUSE + 1500
  const ticked = dropped + 1500
  const end = ticked + 2600
  const carried = new Carried()
  let made: string | null = null
  const row = () => document.querySelector<HTMLElement>(`[data-todo="${made}"]`)
  const change = async (what: Parameters<typeof todos.update>[1]) => {
    if (made) await todos.update(made, what)
  }
  const remove = async () => {
    if (made) await todos.remove(made)
    made = null
  }
  const steps: readonly { at: number; run: () => unknown }[] = [
    {
      at: entered,
      run: async () => {
        fill(field(ADDER), '')
        made = (await addTask(line))?.id ?? null
      },
    },
    {
      at: opened,
      run: async () => {
        await until(row)
        press(`[data-todo="${made}"] .body`)
        await frame()
      },
    },
    { at: titled, run: () => change({ title: TITLE + MORE }) },
    {
      at: labelled,
      run: async () => {
        await change({ labels: ['press', LABEL] })
        fill(field(LABELS), '')
      },
    },
    { at: closed, run: () => press(CLOSE) },
    { at: lifted, run: () => undefined },
    { at: dropped, run: () => change({ priority: 3 }) },
    { at: ticked, run: () => made && tickTask(made, true) },
    { at: end - 400, run: remove },
  ]
  const edges = steps.map((one) => one.at)
  let done = 0
  const go = stepper(async (to) => {
    if (to < done) {
      await remove()
      done = 0
    }
    while (done < to) await steps[done++]?.run()
  })
  const column = () => {
    const head = document.querySelector('[data-todos-column][data-key="3"] h2')?.getBoundingClientRect()
    return head ? { x: head.left + head.width / 2, y: head.bottom + 36 } : null
  }
  const name = () => {
    const found = document.querySelector(NAME)?.getBoundingClientRect()
    return found?.width ? { x: found.right - 30, y: found.top + found.height / 2 } : null
  }
  const card = (part: string) => () => boxOf(`[data-todo="${made}"] ${part}`)
  const moves: readonly Move[] = [
    { at: 0, to: rest },
    { at: 1200, to: rest },
    { at: 2200, to: nudged(box(ADDER), -40, 0), press: true },
    { at: entered - 200, to: nudged(box(ADDER), 20, 22) },
    { at: opened - PAUSE, to: card('.title'), press: true },
    { at: title, to: name, press: true },
    { at: labels, to: box(LABELS), press: true },
    { at: closed - PAUSE, to: box(CLOSE), press: true },
    { at: lifted - PAUSE, to: card('.title'), press: true },
    { at: dropped, to: column, drag: true },
    { at: ticked - PAUSE, to: card('input.tick'), press: true },
    { at: ticked + 1500, to: rest },
  ]
  return {
    period: end,
    ready: async () => {
      for (const one of KEPT) await addTask(one)
      await todos.arrange({ grouping: 'priority' })
      ;(await baseOpening()).openTodos()
      await until(() => document.querySelector('[data-todos-column]'))
    },
    tick: (ms) => {
      const step = stepOf(ms, edges)
      go(step)
      if (step === 0) fill(field(ADDER), typedAt(add, ms - 2500))
      if (step === 2) fill(field(NAME), TITLE + typedAt(more, ms - titling))
      if (step === 3) fill(field(LABELS), typedAt(label, ms - labelling))
      shown(you, ms, moves)
      const held = step === 6 && !phone()
      const source = row()
      if (held) {
        carried.lift(source, LIFTED)
        carried.hold(you.where(), 'rotate(-1.5deg)', 40)
      } else carried.drop()
      if (source) source.style.opacity = held ? '0.25' : ''
    },
  }
}
