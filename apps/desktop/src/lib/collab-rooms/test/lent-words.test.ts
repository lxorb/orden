import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { signedIn } from '../../../../test/signed-in'
import { SharedDoc } from '@orden/editor'
import { receive, syncStep1, syncUpdate, TEXT } from '@orden/rooms'
import { ackFrame } from '@orden/sync-core'
import { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { CarriedRoom, LentWords } from '../src/api'

const ERASED = 'third line\n'
const START = `first line\nsecond line\n${ERASED}`
const STEP2 = 1
const count = (text: string, word: string) => text.split(word).length - 1
class Line {
  static readonly OPEN = 1
  static readonly made = new Map<string, Line>()
  readyState = 0
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: ((event: { code: number; reason: string }) => void) | null = null
  readonly said: Uint8Array[] = []
  readonly coming: Uint8Array[] = []
  constructor(url: string) {
    Line.made.set(url.split('/').at(-1) ?? '', this)
  }
  send(message: unknown) {
    if (message instanceof Uint8Array) this.said.push(message)
  }
  close() {
    this.readyState = 3
  }
}
class Server {
  private readonly lines = new Set<Line>()
  private doc = new Y.Doc()
  private people = new Awareness(this.doc)
  private loose = false
  stored = START
  constructor() {
    this.begin(START)
  }
  get words(): string {
    return this.doc.getText(TEXT).toJSON()
  }
  private begin(words: string) {
    this.people.destroy()
    this.doc = new Y.Doc()
    this.people = new Awareness(this.doc)
    this.doc.getText(TEXT).insert(0, words)
    this.loose = false
    this.stored = words
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      this.loose = true
      for (const line of this.lines) if (line !== origin) line.coming.push(syncUpdate(update))
    })
  }
  joins(line: Line) {
    this.lines.add(line)
    line.coming.push(syncStep1(this.doc))
  }
  leaves(line: Line | null) {
    if (line) this.lines.delete(line)
  }
  takes(message: Uint8Array, line: Line) {
    const back = receive(message, this.doc, this.people, line)
    if (back) line.coming.push(back)
    if (message[0] === 0 && message[1] === STEP2 && !this.loose) line.coming.push(this.ack())
  }
  private ack = () => ackFrame(1, Y.encodeStateVector(this.doc))
  stores() {
    if (!this.loose) return
    this.loose = false
    this.stored = this.words
    for (const line of this.lines) line.coming.push(this.ack())
  }
  anew() {
    this.begin(this.words)
  }
}
class Window {
  line: Line | null = null
  dirty = false
  overs = 0
  readonly typed: string[] = []
  private live = new SharedDoc(START)
  private lent = this.lentFrom({ read: START })
  private met = vi.spyOn(this.lent, 'met')
  private room: CarriedRoom | null = null
  constructor(
    private readonly name: string,
    private readonly server: Server,
  ) {}
  get words(): string {
    return this.live.roomWords.toString()
  }
  private lentFrom(unsent: ConstructorParameters<typeof LentWords>[1]): LentWords {
    const again = () => {
      this.overs++
      this.leave()
      this.enter()
    }
    return new LentWords(this.live, unsent, { stored: (all) => (this.dirty = !all), again, keeps: () => false })
  }
  private enter() {
    const nothing = () => undefined
    const who = { name: this.name, accent: 'blue' }
    const heard = {
      onPeers: nothing,
      gone: nothing,
      reads: nothing,
      refused: nothing,
      shut: nothing,
      holds: () => true,
    }
    const { live: note, lent: carrying } = this
    this.room = new CarriedRoom({
      noteId: this.name,
      signIn: signedIn('it'),
      who,
      scheme: 'dark',
      ...heard,
      note,
      carrying,
    })
  }
  private leave() {
    this.server.leaves(this.line)
    this.line = null
    this.room?.leave()
    this.room = null
  }
  type() {
    const [top, below] = ['top', 'below'].map((at) => `<${this.name}${String(this.typed.length)} ${at}>`)
    this.dirty = true
    for (const [after, word] of [['', top] as const, ['second line\n', below] as const]) {
      const at = this.words.indexOf(after) + after.length
      this.live.edit([{ from: at, to: at, insert: `${word ?? ''}\n` }])
      this.typed.push(word ?? '')
    }
  }
  erase() {
    this.dirty = true
    const at = this.words.indexOf(ERASED)
    this.live.edit([{ from: at, to: at + ERASED.length, insert: '' }])
  }
  connect() {
    if (!this.room) this.enter()
    if (!Line.made.has(this.name)) window.dispatchEvent(new Event('online'))
    const line = Line.made.get(this.name)
    if (!line) throw new Error(`${this.name} has no line`)
    Line.made.delete(this.name)
    this.line = line
    line.readyState = Line.OPEN
    line.onopen?.()
    this.server.joins(line)
  }
  cut() {
    const { line } = this
    this.server.leaves(line)
    this.line = null
    line?.onclose?.({ code: 1006, reason: '' })
  }
  async hear() {
    const { line } = this
    if (!line) return
    for (const message of line.said.splice(0)) this.server.takes(message, line)
    for (const message of line.coming.splice(0)) {
      line.onmessage?.({ data: message.slice().buffer })
      await this.met.mock.results.at(-1)?.value
    }
  }
  restart() {
    const { words, dirty } = this
    const unsent = structuredClone(dirty ? this.lent.unsent() : { read: words })
    this.close()
    this.live = new SharedDoc(words)
    this.lent = this.lentFrom(unsent)
    this.met = vi.spyOn(this.lent, 'met')
    expect([this.words, this.dirty, this.lent.unsent()]).toEqual([words, dirty, unsent])
  }
  close() {
    this.leave()
  }
}
type Step = `${'type' | 'erase' | 'connect' | 'cut' | 'hear' | 'restart'} ${0 | 1}` | 'store' | 'anew'
class World {
  private readonly server = new Server()
  private readonly windows = [new Window('a', this.server), new Window('b', this.server)] as const
  private begun = 0
  async does(step: Step) {
    const [what, whose] = step.split(' ')
    const window = this.windows[whose === '1' ? 1 : 0]
    if (what === 'type') window.type()
    else if (what === 'erase') window.erase()
    else if (what === 'connect') window.connect()
    else if (what === 'cut') window.cut()
    else if (what === 'hear') await window.hear()
    else if (what === 'restart') window.restart()
    else if (what === 'store') this.server.stores()
    else {
      for (const one of this.windows) if (one.line) one.cut()
      this.server.anew()
      this.begun++
    }
    for (const { dirty, typed } of this.windows)
      if (!dirty) expect(typed.filter((word) => !this.server.stored.includes(word))).toEqual([])
  }
  next(steps: readonly Step[]): Step[] {
    const last = steps.at(-1)
    const own = ([0, 1] as const).flatMap((at): Step[] => {
      const on = this.windows[at].line !== null
      return [
        `type ${at}`,
        `restart ${at}`,
        ...(on ? ([`cut ${at}`, `hear ${at}`] as const) : ([`connect ${at}`] as const)),
      ]
    })
    const twice = (one: Step) => one === last && (!one.startsWith('restart') || one === steps.at(-2))
    return [...own, 'store' as const, ...(this.begun ? [] : (['anew'] as const))].filter((one) => !twice(one))
  }
  async ends() {
    for (let round = 0; round < 12; round++) {
      for (const window of this.windows) if (!window.line) window.connect()
      for (const window of this.windows) await window.hear()
      if (round % 3 === 2) this.server.stores()
    }
    const { words } = this.server
    const lines = START.trim().split('\n')
    const all = [
      ...lines.filter((line) => line !== 'third line' || words.includes(line)),
      ...this.windows.flatMap(({ typed }) => typed),
    ]
    expect(all.filter((word) => count(words, word) !== 1)).toEqual([])
    expect(words.length).toBe(all.reduce((sum, word) => sum + word.length + 1, 0))
    expect(this.windows.map((one) => [one.words, one.dirty])).toEqual([
      [words, false],
      [words, false],
    ])
    if (!this.begun) expect(this.windows.map(({ overs }) => overs)).toEqual([0, 0])
    for (const window of this.windows) window.close()
    vi.clearAllTimers()
  }
}
const JOINED: Step[] = ['connect 0', 'connect 1', 'hear 0', 'hear 1']
const APART: Step[] = [...JOINED, 'cut 0', 'cut 1']
const HERE: [string, Step[]][] = [
  ['two windows open before a room answered', []],
  ['words typed in both before a room answered', ['type 0', 'type 1']],
  ['two windows in the room', JOINED],
  ['words sent but not stored', [...JOINED, 'type 0', 'hear 0']],
  ['a line erased beside words sent but not stored', [...JOINED, 'type 0', 'hear 0', 'erase 1', 'hear 1']],
  ['words typed in both without a line', [...APART, 'type 0', 'type 1']],
  [
    'a line that came back while the other window wrote',
    [...APART, 'type 0', 'connect 0', 'connect 1', 'hear 1', 'type 1', 'hear 1'],
  ],
]
beforeAll(() => {
  vi.stubGlobal('WebSocket', Line)
  vi.stubGlobal('window', new EventTarget())
  vi.useFakeTimers()
})
afterAll(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
test.each(HERE)(
  'from %s, whatever comes next, every word is in the note once and unsent until it is stored',
  async (_from, before) => {
    const waiting: Step[][] = [[]]
    let runs = 0
    for (let steps = waiting.pop(); steps; steps = waiting.pop()) {
      const world = new World()
      try {
        for (const step of [...before, ...steps]) await world.does(step)
        if (steps.length < 3) for (const one of world.next(steps)) waiting.push([...steps, one])
        await world.ends()
      } catch (error) {
        throw new Error(`after ${[...before, ...steps].join(', ')}`, { cause: error })
      }
      runs++
    }
    expect(runs).toBeGreaterThan(500)
  },
  120_000,
)
