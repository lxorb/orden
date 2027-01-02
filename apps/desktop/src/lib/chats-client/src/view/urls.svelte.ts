import type { FileRef } from '@orden/chats'
import type { LargePicture } from '@orden/contracts'
import { giveOut } from '../../../downloads/src/api'
import type { Made } from '../files.svelte'
import { isVideo } from './media'
import { store } from './source.svelte'

export const fileUrl = (chat: string, hash: string, made?: Made): string | null => store().files.url(chat, hash, made)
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
