import { pressLoaded } from '@orden/contracts'
import { createSubscriber } from 'svelte/reactivity'
import { giveOut } from '../../../downloads/src/api'
import type { ChatFiles } from '../files.svelte'
import { store } from './source.svelte'

const FIRST_WAIT = 2_000
const LONGEST_WAIT = 5 * 60_000
class DrawnFile {
  private held: string | null = null
  private asking = false
  private tries = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private redraw: (() => void) | null = null
  private readonly drawn = createSubscriber((redraw) => {
    this.redraw = redraw
    const online = () => {
      this.tries = 0
      this.ask()
    }
    window.addEventListener('online', online)
    this.ask()
    return () => {
      this.redraw = null
      window.removeEventListener('online', online)
      clearTimeout(this.timer)
    }
  })
  constructor(private readonly fetched: () => Promise<string | null>) {}
  get url(): string | null {
    this.drawn()
    return this.held
  }
  private ask(): void {
    if (this.held !== null || this.asking) return
    clearTimeout(this.timer)
    this.asking = true
    void this.fetched()
      .catch(() => null)
      .then((url) => {
        this.asking = false
        this.held = url
        if (!this.redraw) return
        if (url !== null) this.redraw()
        else this.timer = setTimeout(() => this.ask(), this.nextWait())
      })
  }
  private nextWait(): number {
    return Math.min(FIRST_WAIT * 2 ** this.tries++, LONGEST_WAIT) * (0.75 + Math.random() / 2)
  }
}
interface Session {
  from: ChatFiles
  me: string | null
  epoch: number
  drawn: Record<string, DrawnFile>
}
let session: Session | null = null
export function fileUrl(chat: string, hash: string): string | null {
  const { me, files: from } = store()
  const { epoch } = from
  if (session?.from !== from || session.me !== me || session.epoch !== epoch) session = { from, me, epoch, drawn: {} }
  return (session.drawn[`${chat}/${hash}`] ??= new DrawnFile(() => from.url(chat, hash))).url
}
export function saveFile(event: MouseEvent, chat: string, file: { name: string; hash: string }): void {
  event.preventDefault()
  const element = event.currentTarget instanceof Element ? event.currentTarget : null
  const blob = async (): Promise<Blob> => {
    const one = await store().files.blob(chat, file.hash)
    if (!one) throw new Error(`${file.name} did not come`)
    return one
  }
  void pressLoaded(() => giveOut(file.name, blob, { element }, `${chat}/${file.hash}`))
}
