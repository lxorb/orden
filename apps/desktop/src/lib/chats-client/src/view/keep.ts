import type { FileRef, Message } from '@orden/chats'
import { isWho } from '@orden/chats/wire'
import { chatLink } from '@orden/chats/links'
import { storeBeside, workspace } from '../../../workspace/src/api'
import { asked, folderOf, joinPath } from '../../../platform/src/api'
import { showQuickAdd } from '@orden/contracts'
import { writeNewNote } from '../../../file-writes/src/api'
import { busy } from '../../../ui-kit/src/api'
import type { ChatPage } from './chat.svelte'
import { noteNameOf, quoted, taskWords } from './keep-words'
import { nameOf } from './people'
import { store } from './source.svelte'
import { fullTime } from './when'

function linkBack(page: ChatPage, message: Message): string {
  return `[#${page.entry?.name ?? ''}](${chatLink(page.id, message.id)})`
}
export function addAsTask(page: ChatPage, message: Message, space: string | null): void {
  const called = message.mentions
    .filter(isWho)
    .filter((who) => who !== page.me)
    .map((who) => nameOf(who, page.members, space))
  showQuickAdd({
    text: taskWords(message.body || (message.files.at(0)?.name ?? ''), called),
    description: linkBack(page, message),
  })
}
async function filesBeside(
  chat: string,
  files: readonly FileRef[],
  note: string,
): Promise<Map<FileRef, string> | null> {
  const read: [FileRef, Blob][] = []
  for (const file of files) {
    const blob = await store()
      .files.blob(chat, file.hash)
      .catch(() => null)
    if (!blob) return null
    read.push([file, blob])
  }
  const kept = new Map<FileRef, string>()
  for (const [file, blob] of read) {
    const written = await storeBeside(await blob.arrayBuffer(), note, file.name)
    if (written === null) return null
    kept.set(file, written)
  }
  return kept
}
export async function saveAsNote(page: ChatPage, message: Message, space: string | null): Promise<void> {
  const entry = page.entry
  if (!entry?.path || !(await workspace.takesWritesAt(entry.path))) return
  const folder = folderOf(entry.path)
  const name = noteNameOf(message.body, entry.name ?? 'Chat')
  const wanted = joinPath(folder, await workspace.freeNameOnDisk(folder, `${name}.md`))
  const replies = message.replies ? await store().history(page.id, { parent: message.id, limit: 200 }) : []
  const said = [message, ...replies.filter((reply) => !reply.deleted)]
  const files = said.flatMap((one) => one.files)
  const kept = await filesBeside(page.id, files, wanted)
  if (!kept) {
    busy.failed(`${name} could not be written.`)
    return
  }
  const parts = said.map((one) => {
    const beside = one.files.flatMap((file) => kept.get(file) ?? [])
    return quoted(nameOf(one.author, page.members, space), fullTime(one.at), one.body, beside)
  })
  const path = await asked(() => writeNewNote(wanted, `${parts.join('\n\n')}\n\n${linkBack(page, message)}\n`))
  if (path === null) return
  await workspace.fileCame(path, 'file', null)
  await workspace.open(path)
}
