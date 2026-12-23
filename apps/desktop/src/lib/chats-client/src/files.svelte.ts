import type { Who } from '@orden/chats'
import { heldFiles } from './held-files.svelte'
import { Once } from './once'
import type { ChatServer } from './server'

export class ChatFiles {
  epoch = $state(0)
  private readonly blobs = new Once<Blob>()
  private readonly urls = new Once<string>()
  constructor(
    private readonly server: ChatServer,
    private readonly me: () => Who | null,
  ) {}
  blob(chat: string, hash: string): Promise<Blob | null> {
    const held = heldFiles.blobOf(hash)
    if (held) return Promise.resolve(held)
    return this.blobs.get(`${this.me()}/${chat}/${hash}`, () => this.server.fileOf(chat, hash))
  }
  url(chat: string, hash: string): Promise<string | null> {
    return this.urls.get(`${this.me()}/${chat}/${hash}`, async () => {
      const blob = await this.blob(chat, hash)
      return blob && URL.createObjectURL(blob)
    })
  }
  forget(mineToo: boolean): void {
    const mine = `${this.me()}/`
    const goes = (key: string) => mineToo || !key.startsWith(mine)
    this.epoch++
    this.blobs.forget(goes)
    this.urls.forget(goes, (url) => URL.revokeObjectURL(url))
  }
}
