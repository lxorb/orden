import type { Message } from '@orden/chats'
import { fitted, gallery, galleryWidth, sortFiles } from './media'
import type { Item } from './rows'
import { onlyEmoji } from './body'

const LINE = 22
const BIG_LINE = 40
const GUTTER = 96
export const READABLE = 760
const CHARACTER = 7.7
export function estimate(item: Item, width: number): number {
  if (item.kind === 'day') return 36
  if (item.kind === 'new') return item.at === null ? 24 : 32
  return messageHeight(item.message, item.head, width)
}
function messageHeight(message: Message, head: boolean, width: number): number {
  const column = Math.min(READABLE, Math.max(120, width - GUTTER))
  let height = head ? 30 : 6
  if (message.deleted) return height + LINE
  if (message.quote !== undefined) height += 24
  height += !message.files.length && onlyEmoji(message.body) ? BIG_LINE : linesOf(message.body, column) * LINE
  const { seen, heard, other } = sortFiles(message.files)
  if (seen.length === 1 && seen[0]) height += fitted(seen[0], column).height + 6
  else if (seen.length > 1) {
    const { across, shown } = gallery(seen)
    const side = galleryWidth(column) / across
    height += Math.ceil(shown.length / across) * side + 6
  }
  height += heard.length * 48 + other.length * 52
  if (message.preview) height += message.preview.picture ? 96 : 64
  if (message.poll) height += 108 + message.poll.answers.length * 54
  if (Object.keys(message.reactions).length) height += 30
  if (message.replies) height += 28
  return height
}
function linesOf(body: string, column: number): number {
  if (!body) return 0
  const across = Math.max(10, Math.floor(column / CHARACTER))
  let lines = 0
  for (const line of body.split('\n')) lines += Math.max(1, Math.ceil(line.length / across))
  return lines
}
