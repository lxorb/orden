import type { IconNode } from 'lucide'
import AudioLines from 'lucide/dist/esm/icons/audio-lines.mjs'
import Camera from 'lucide/dist/esm/icons/camera.mjs'
import ChartColumn from 'lucide/dist/esm/icons/chart-column.mjs'
import Heading1 from 'lucide/dist/esm/icons/heading-1.mjs'
import Heading2 from 'lucide/dist/esm/icons/heading-2.mjs'
import Heading3 from 'lucide/dist/esm/icons/heading-3.mjs'
import Heading4 from 'lucide/dist/esm/icons/heading-4.mjs'
import Heading5 from 'lucide/dist/esm/icons/heading-5.mjs'
import Heading6 from 'lucide/dist/esm/icons/heading-6.mjs'
import Image from 'lucide/dist/esm/icons/image.mjs'
import Link from 'lucide/dist/esm/icons/link.mjs'
import List from 'lucide/dist/esm/icons/list.mjs'
import ListOrdered from 'lucide/dist/esm/icons/list-ordered.mjs'
import ListTodo from 'lucide/dist/esm/icons/list-todo.mjs'
import MessageSquare from 'lucide/dist/esm/icons/message-square.mjs'
import MessageSquareWarning from 'lucide/dist/esm/icons/message-square-warning.mjs'
import Mic from 'lucide/dist/esm/icons/mic.mjs'
import Pilcrow from 'lucide/dist/esm/icons/pilcrow.mjs'
import ScissorsLineDashed from 'lucide/dist/esm/icons/scissors-line-dashed.mjs'
import SeparatorHorizontal from 'lucide/dist/esm/icons/separator-horizontal.mjs'
import Sigma from 'lucide/dist/esm/icons/sigma.mjs'
import Sparkles from 'lucide/dist/esm/icons/sparkles.mjs'
import SquareCode from 'lucide/dist/esm/icons/square-code.mjs'
import Superscript from 'lucide/dist/esm/icons/superscript.mjs'
import Table from 'lucide/dist/esm/icons/table.mjs'
import TableOfContents from 'lucide/dist/esm/icons/table-of-contents.mjs'
import TextQuote from 'lucide/dist/esm/icons/text-quote.mjs'

export interface SlashLook {
  group: string
  icon: IconNode
  markdown?: string
}
const BASIC = 'Basic blocks'
const MEDIA = 'Media'
const ADVANCED = 'Advanced'
const INLINE = 'Inline'
const HEADINGS = [Heading1, Heading2, Heading3, Heading4, Heading5, Heading6]
export const SLASH_LOOKS: ReadonlyMap<string, SlashLook> = new Map<string, SlashLook>([
  ['paragraph.body', { group: BASIC, icon: Pilcrow }],
  ...HEADINGS.map((icon, at): [string, SlashLook] => [
    `paragraph.heading-${at + 1}`,
    { group: BASIC, icon, markdown: '#'.repeat(at + 1) },
  ]),
  ['paragraph.bullet-list', { group: BASIC, icon: List, markdown: '-' }],
  ['paragraph.ordered-list', { group: BASIC, icon: ListOrdered, markdown: '1.' }],
  ['paragraph.task-list', { group: BASIC, icon: ListTodo, markdown: '- [ ]' }],
  ['paragraph.quote', { group: BASIC, icon: TextQuote, markdown: '>' }],
  ['paragraph.callout', { group: BASIC, icon: MessageSquareWarning, markdown: '> [!NOTE]' }],
  ['paragraph.code-block', { group: BASIC, icon: SquareCode, markdown: '```' }],
  ['paragraph.table', { group: BASIC, icon: Table, markdown: '| |' }],
  ['paragraph.rule', { group: BASIC, icon: SeparatorHorizontal, markdown: '---' }],
  ['picture', { group: MEDIA, icon: Image }],
  ['photo', { group: MEDIA, icon: Camera }],
  ['record', { group: MEDIA, icon: Mic }],
  ['dictate', { group: MEDIA, icon: AudioLines }],
  ['paragraph.math-block', { group: ADVANCED, icon: Sigma, markdown: '$$' }],
  ['paragraph.chart', { group: ADVANCED, icon: ChartColumn, markdown: '```chart' }],
  ['ai-block', { group: ADVANCED, icon: Sparkles, markdown: '```ai' }],
  ['paragraph.toc', { group: ADVANCED, icon: TableOfContents, markdown: '[toc]' }],
  ['page-break', { group: ADVANCED, icon: ScissorsLineDashed }],
  ['format.link', { group: INLINE, icon: Link, markdown: '[]()' }],
  ['paragraph.footnote', { group: INLINE, icon: Superscript, markdown: '[^1]' }],
  ['format.comment', { group: INLINE, icon: MessageSquare, markdown: '<!-- -->' }],
])
export const SLASH_ORDER: readonly string[] = [...SLASH_LOOKS.keys()]
