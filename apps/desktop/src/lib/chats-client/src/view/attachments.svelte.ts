import type { FileRef } from '@orden/chats'
import { fileNameOf } from '@orden/chats/file-name'
import { ulid } from '@orden/chats/ids'
import { MOST_FILES } from '@orden/chats/limits'
import { sha256 } from '../../../platform/src/api'
import { type HeldFile, heldFiles } from '../held-files.svelte'
import type { Draft } from '../shapes'
import { type Prepared, prepared } from './prepare'
import { store } from './source.svelte'

const hashOf = async (file: Blob) => sha256(await file.arrayBuffer())
export async function described(ready: Prepared): Promise<Pick<HeldFile, 'ref' | 'blob' | 'preview'>> {
  const { blob, preview } = ready
  const ref: FileRef = {
    hash: await hashOf(blob),
    name: fileNameOf(ready.name),
    size: blob.size,
    type: ready.type,
    ...(ready.width ? { width: ready.width } : {}),
    ...(ready.height ? { height: ready.height } : {}),
    ...(preview ? { preview: await hashOf(preview) } : {}),
    ...(ready.seconds ? { seconds: ready.seconds } : {}),
    ...(ready.wave ? { wave: ready.wave } : {}),
  }
  return { ref, blob, ...(preview ? { preview } : {}) }
}
export async function hold(ready: Prepared, at: Pick<HeldFile, 'who' | 'draft' | 'message'>): Promise<FileRef> {
  const file = await described(ready)
  heldFiles.add({ ...file, ...at })
  return file.ref
}
export async function sendFiles(
  chat: string,
  draft: Pick<Draft, 'body' | 'account'>,
  files: readonly File[],
): Promise<string> {
  const message = ulid(Date.now(), Math.random)
  const at = { who: draft.account, draft: chat, message }
  const refs: FileRef[] = []
  for (const file of files) refs.push(await hold(await prepared(file), at))
  return store().post(chat, { ...draft, message, files: refs })
}
interface Attachment {
  readonly id: string
  readonly name: string
  readonly type: string
  readonly ref: FileRef | null
  readonly failed: boolean
}
export class Attachments {
  private reading = $state.raw<readonly Attachment[]>([])
  constructor(private readonly draft: () => string) {}
  get list(): readonly Attachment[] {
    const held = heldFiles.ofDraft(store().accountId, this.draft())
    return [...held.map(({ id, ref }) => ({ id, name: ref.name, type: ref.type, ref, failed: false })), ...this.reading]
  }
  get ready(): boolean {
    return !this.reading.length
  }
  async add(files: readonly File[]): Promise<boolean> {
    const who = store().accountId
    const draft = this.draft()
    const coming = files
      .slice(0, MOST_FILES - this.list.length)
      .map((file) => ({ file, id: ulid(Date.now(), Math.random), name: file.name, type: file.type }))
    this.reading = [...this.reading, ...coming.map((one) => ({ ...one, ref: null, failed: false }))]
    for (const { file, id } of coming) {
      const ready = await prepared(file)
        .then(described)
        .catch(() => null)
      if (!this.reading.some((one) => one.id === id)) continue
      if (ready) {
        this.remove(id)
        heldFiles.add({ ...ready, who, draft, message: null })
      } else this.reading = this.reading.map((one) => (one.id === id ? { ...one, failed: true } : one))
    }
    return coming.length === files.length && this.ready
  }
  remove(id: string): void {
    this.reading = this.reading.filter((one) => one.id !== id)
    heldFiles.letGo((one) => one.id === id)
  }
  send(): Pick<Draft, 'message' | 'files'> {
    const message = ulid(Date.now(), Math.random)
    const files = heldFiles.send(store().accountId, this.draft(), message)
    return files.length ? { message, files } : {}
  }
}
