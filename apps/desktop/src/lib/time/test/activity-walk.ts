import { vi } from 'vitest'
import { FakeTimeServer, memoryDisk } from '../src/fake-server'
import { TimeStore } from '../src/store.svelte'

type TimeDisk = ReturnType<typeof memoryDisk>
type TimeServer = NonNullable<Parameters<TimeStore['opened']>[0]['server']>
type Span = TimeStore['spans'][number]
const goOn = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const hops = (many: number) =>
  Array.from({ length: many }).reduce<Promise<void>>((last) => last.then(() => undefined), Promise.resolve())
const MINUTE = 60_000
const ACTIVITIES = ['Write', 'Read', 'Run']
const WAITS = [40, 900, 6000, 45_000, 70_000, 20 * MINUTE, 300 * MINUTE]

interface Life {
  alive: boolean
  store: TimeStore
}
interface Device {
  name: string
  disk: TimeDisk
  online: boolean
  life: Life | null
}
const shown = (spans: readonly Span[]) => JSON.stringify([...spans].sort((a, b) => (a.id < b.id ? -1 : 1)))

class Walk {
  readonly log: string[] = []
  private readonly server = new FakeTimeServer()
  private readonly devices: Device[]
  private readonly started = new Map<string, { start: number; activity: string | null; free: boolean }>()
  private readonly acts: number[] = []
  private last: string | null = null
  private state: number
  constructor(seed: number) {
    this.state = seed * 7919 + 1
    vi.useFakeTimers()
    vi.stubGlobal('BroadcastChannel', undefined)
    vi.setSystemTime(Date.parse('2027-03-27T20:00:00Z'))
    this.devices = ['laptop', 'phone'].map((name) => ({ name, disk: memoryDisk(name), online: true, life: null }))
  }
  private below(most: number): number {
    this.state = (this.state * 48_271) % 2_147_483_647
    return this.state % most
  }
  private say(what: string): void {
    this.log.push(`${new Date().toISOString()} ${what}`)
  }
  private check(good: boolean, what: string): void {
    if (!good) throw new Error(what)
  }
  private wait(ms: number): Promise<void> {
    return new Promise((done) => setTimeout(done, ms))
  }
  private diskOf(device: Device, life: Life): TimeDisk {
    const { disk } = device
    const late =
      <Given extends unknown[], Answer>(run: (...given: Given) => Promise<Answer>) =>
      async (...given: Given): Promise<Answer> => {
        await hops(this.below(9))
        if (!life.alive) return new Promise<never>(() => undefined)
        return run(...given)
      }
    return {
      ...disk,
      rows: late((only) => disk.rows(only)),
      put: late((...given: Parameters<TimeDisk['put']>) => disk.put(...given)),
      cursor: late(() => disk.cursor()),
    }
  }
  private reached(device: Device): void {
    if (!device.online) throw new Error('offline')
  }
  private serverOf(device: Device, life: Life): TimeServer {
    const over = async <Answer>(run: () => Promise<Answer>): Promise<Answer> => {
      await this.wait(this.below(900))
      if (!life.alive) return new Promise<never>(() => undefined)
      this.reached(device)
      const answer = await run()
      await this.wait(this.below(900))
      this.reached(device)
      if (this.below(10) === 0) throw new Error('the answer was lost')
      return answer
    }
    return {
      pull: (since) => over(() => this.server.pull(since)),
      push: (changes) => over(() => this.server.push(changes)),
    }
  }
  private async open(device: Device): Promise<TimeStore> {
    const life: Life = { alive: true, store: new TimeStore(() => Promise.resolve(this.diskOf(device, life))) }
    device.life = life
    await life.store.opened({ owner: 'me', server: this.serverOf(device, life), device: device.name })
    return life.store
  }
  close(device: Device): void {
    if (device.life) device.life.alive = false
    device.life = null
  }
  private free(id: string): void {
    const one = this.started.get(id)
    if (one) one.free = true
  }
  private async act(device: Device, store: TimeStore): Promise<void> {
    const turn = this.below(10)
    const before = shown(store.spans)
    const running = store.running.map((one) => one.id)
    if (turn < 5) {
      const activity = store.live[this.below(store.live.length)]
      if (!activity) return
      const span = await store.keeps(() => store.start(activity.id))
      if (!span) return
      this.say(`${device.name} starts ${activity.name} as ${span.id}`)
      this.started.set(span.id, { start: span.start, activity: activity.id, free: false })
      this.last = span.id
      this.check(store.running.map((one) => one.id).join() === span.id, `${span.id} does not run alone`)
    } else if (turn < 8) {
      this.say(`${device.name} stops ${running.join()}`)
      await store.keeps(() => store.stop())
      if (running.length) this.last = null
      this.check(!store.running.length, 'something still runs')
    } else {
      this.say(`${device.name} changes a note`)
      const span = store.spans[this.below(store.spans.length || 1)]
      if (span) store.changeSpan(span.id, { note: `note ${String(this.acts.length)}` })
      return
    }
    this.acts.push(Date.now())
    if (this.below(3)) return
    const after = shown(store.spans)
    this.say(`${device.name} takes it back`)
    if (before === after || !(await store.keeps(() => store.undoSchedule()))) return
    this.check(shown(store.spans) === before, `undo left ${shown(store.spans)} for ${before}`)
    this.last = null
    if (this.below(2)) {
      for (const [id, one] of this.started) if (!store.span(id) && one.start === Date.now()) this.free(id)
      return
    }
    this.say(`${device.name} brings it again`)
    await store.keeps(() => store.redoSchedule())
    this.check(shown(store.spans) === after, `redo left ${shown(store.spans)} for ${after}`)
  }
  private async step(): Promise<void> {
    const device = this.devices[this.below(2)]
    if (!device) return
    const store = device.life?.store ?? (await this.open(device))
    const turn = this.below(12)
    if (turn < 8) await this.act(device, store)
    else if (turn < 10) {
      device.online = !device.online
      this.say(`${device.name} is ${device.online ? 'online' : 'offline'}`)
    } else if (turn < 11) {
      this.say(`${device.name} dies`)
      this.close(device)
    } else void store.exchange()
    this.check(store.running.length < 2, 'two run at once')
  }
  async run(steps: number): Promise<void> {
    const [first] = this.devices
    if (!first) return
    const store = await this.open(first)
    for (const name of ACTIVITIES) await store.keeps(() => store.addActivity(name))
    await goOn(9000)
    for (let at = 0; at < steps; at += 1) {
      await this.step()
      await goOn(20 + this.below(WAITS[this.below(WAITS.length)] ?? 40))
    }
    await this.end()
  }
  private async end(): Promise<void> {
    this.say('the end')
    const stores: TimeStore[] = []
    for (const device of this.devices) {
      device.online = true
      stores.push(device.life?.store ?? (await this.open(device)))
    }
    for (let round = 0; round < 12; round += 1) {
      for (const store of stores) void store.exchange()
      await goOn(9000)
    }
    const [one, other] = stores
    if (!one || !other) return
    this.check(shown(one.spans) === shown(other.spans), `the two differ: ${shown(one.spans)} and ${shown(other.spans)}`)
    this.check(one.running.length < 2, 'two run at the end')
    if (this.last) {
      this.check(
        one.running.map(({ id }) => id).join() === this.last,
        `${this.last} was started last, ${one.running.map(({ id }) => id).join()} runs`,
      )
    }
    for (const [id, { start, activity, free }] of this.started) {
      const span = one.span(id)
      const short = this.acts.some((at) => at > start && at - start < MINUTE)
      this.check(!!span || free || short, `${id} is lost`)
      this.check(!span || (span.start === start && span.activity === activity), `${id} is not what was started`)
      this.check((span?.end ?? start) >= start, `${id} ends before it starts`)
    }
  }
  finish(): void {
    for (const device of this.devices) this.close(device)
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
}
export async function walked(seed: number, steps: number): Promise<void> {
  const walk = new Walk(seed)
  try {
    await walk.run(steps)
  } catch (error) {
    throw new Error(`seed ${String(seed)}: ${String(error)}\n${walk.log.join('\n')}`, { cause: error })
  } finally {
    walk.finish()
  }
}
