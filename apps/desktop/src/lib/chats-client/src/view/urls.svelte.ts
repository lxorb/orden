import type { FileRef } from '@orden/chats'
import type { LargePicture } from '@orden/contracts'
import { createSubscriber } from 'svelte/reactivity'
import { giveOut } from '../../../downloads/src/api'
import { retrying } from '../../../platform/src/api'
import type { ChatFiles } from '../files.svelte'
import { isVideo } from './media'
import { store } from './source.svelte'

const WAITS = { first: 2_000, most: 5 * 60_000 }
class DrawnFile {
  private held: string | null = null
  private asking = false
  private readonly retry = retrying(() => this.ask(), { waits: WAITS })
  private redraw: (() => void) | null = null
  private readonly drawn = createSubscriber((redraw) => {
    this.redraw = redraw
    this.ask()
    return () => {
      this.redraw = null
      this.retry.rest()
    }
  })
  constructor(private readonly fetched: () => Promise<string | null>) {}
  get url(): string | null {
    this.drawn()
    return this.held
  }
  private ask(): void {
    if (this.held !== null || this.asking) return
    this.asking = true
    void this.fetched()
      .catch(() => null)
      .then((url) => {
        this.asking = false
        this.held = url
        if (!this.redraw) return
        if (url !== null) this.redraw()
        else this.retry.again()
      })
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
export const largeOf = (chat: string, file: FileRef): LargePicture => ({
  name: file.name,
  film: isVideo(file),
  get url() {
    return fileUrl(chat, file.hash)
  },
  get preview() {
    return file.preview ? fileUrl(chat, file.preview) : null
  },
  save: (event) => saveFile(event, chat, file),
})
export function saveFile(
  event: Parameters<NonNullable<LargePicture['save']>>[0],
  chat: string,
  file: { name: string; hash: string },
): void {
  event?.preventDefault()
  const element = event?.currentTarget instanceof Element ? event.currentTarget : null
  const blob = async (): Promise<Blob> => {
    const one = await store().files.blob(chat, file.hash)
    if (!one) throw new Error(`${file.name} did not come`)
    return one
  }
  void giveOut(file.name, blob, { element }, `${chat}/${file.hash}`)
}
