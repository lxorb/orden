import type { FileRef } from '@orden/chats'
import { fileNameOf } from '@orden/chats/file-name'
import { ulid } from '@orden/chats/ids'
import { MOST_FILES } from '@orden/chats/limits'
import type { Owing } from '../../../held-database/src/api'
import { sha256 } from '../../../platform/src/api'
import { heldFiles } from '../held-files.svelte'
import type { HeldFile } from '../kept-cache'
import type { Draft, Filed } from '../shapes'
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
export async function hold(
  ready: readonly Prepared[],
  { who, draft }: Pick<HeldFile, 'who' | 'draft'>,
  from?: readonly Owing[],
): Promise<readonly HeldFile[]> {
  const files = await Promise.all(ready.map(described))
  return heldFiles.add(
    files.map((one) => ({ ...one, who, draft })),
    from,
  )
}
export async function sendFiles(
  chat: string,
  draft: Pick<Draft, 'body' | 'account'>,
  files: readonly File[],
): Promise<string> {
  const ready: Prepared[] = []
  for (const file of files) ready.push(await prepared(file))
  const held = await hold(ready, { who: draft.account, draft: chat })
  return store().post(chat, { ...draft, files: held })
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
  constructor(
    private readonly who: string | null,
    private readonly draft: () => string,
  ) {}
  get list(): readonly Attachment[] {
    const held = heldFiles.ofDraft(this.who, this.draft())
    return [...held.map(({ id, ref }) => ({ id, name: ref.name, type: ref.type, ref, failed: false })), ...this.reading]
  }
  get ready(): boolean {
    return !this.reading.length
  }
  async add(files: readonly File[], draft = this.draft()): Promise<boolean> {
    const coming = files
      .slice(0, MOST_FILES - this.list.length)
      .map((file) => ({ file, id: ulid(Date.now(), Math.random), name: file.name, type: file.type }))
    this.reading = [...this.reading, ...coming.map((one) => ({ ...one, ref: null, failed: false }))]
    for (const { file, id } of coming) {
      const made = await prepared(file)
        .then((ready) => hold([ready], { who: this.who, draft }))
        .catch(() => null)
      const wanted = this.reading.some((one) => one.id === id)
      if (made && !wanted) heldFiles.letGo((one) => made.includes(one))
      this.reading = made
        ? this.reading.filter((one) => one.id !== id)
        : this.reading.map((one) => (one.id === id ? { ...one, failed: true } : one))
    }
    return coming.length === files.length && this.ready
  }
  remove(id: string): void {
    this.reading = this.reading.filter((one) => one.id !== id)
    heldFiles.letGo((one) => one.id === id)
  }
  get files(): readonly Filed[] {
    return this.filesOf(this.draft())
  }
  filesOf(draft: string): readonly Filed[] {
    return heldFiles.ofDraft(this.who, draft)
  }
}
