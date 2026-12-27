import type { Input } from '@lezer/common'
import { tags } from '@lezer/highlight'
import type { BlockContext, Line, MarkdownConfig } from '@lezer/markdown'
import { stripLine } from '@orden/markdown/comments'
import { frontMatterBlock } from '@orden/markdown/front-matter'
import { restOf } from '@orden/markdown/grammar'
import { markTags } from '@orden/markdown/mark-tags'
import { asks, readsOnToTheEnd } from '@orden/markdown/reuse'
import { outsideComments } from './comment-state'

const PercentCommentBlock: MarkdownConfig = {
  parseBlock: [
    {
      name: 'PercentCommentBlock',
      before: 'HTMLBlock',
      endLeaf: (cx: BlockContext, line: Line) => opensPercentBlock(cx, restOf(line)),
      parse(cx: BlockContext, line: Line) {
        if (!opensPercentBlock(cx, restOf(line))) return false
        const from = cx.lineStart + line.pos
        let to = cx.lineStart + line.text.length
        while (cx.nextLine()) {
          to = cx.lineStart + line.text.length
          if (line.text.slice(line.pos).includes('%%')) {
            cx.nextLine()
            break
          }
        }
        cx.addElement(cx.elt('CommentBlock', from, to))
        return true
      },
    },
  ],
}
function opensPercentBlock(cx: BlockContext, rest: string): boolean {
  if (!rest.startsWith('%%') || stripLine(rest, null).inside !== '%%') return false
  return asks(cx, cx.lineStart, outsideComments)
}
const FrontMatter: MarkdownConfig = {
  defineNodes: [
    { name: 'FrontMatter', block: true, style: markTags.frontMatter },
    { name: 'FrontMatterMark', style: tags.processingInstruction },
  ],
  parseBlock: [
    {
      name: 'FrontMatter',
      before: 'HorizontalRule',
      parse(cx: BlockContext, line: Line) {
        if (cx.lineStart !== 0 || line.text.trim() !== '---') return false
        const { input } = cx as unknown as { input: Input }
        const block = frontMatterBlock(input.read(0, input.length))
        if (!block) {
          readsOnToTheEnd(cx)
          return false
        }
        const marks = [cx.elt('FrontMatterMark', block.from, block.from + 3)]
        let to = block.from + 3
        while (cx.nextLine()) {
          if (cx.lineStart === block.close) {
            marks.push(cx.elt('FrontMatterMark', cx.lineStart, cx.lineStart + 3))
            to = cx.lineStart + 3
            cx.nextLine()
            break
          }
          to = cx.lineStart + line.text.length
        }
        cx.addElement(cx.elt('FrontMatter', 0, to, marks))
        return true
      },
    },
  ],
}
export { FrontMatter, PercentCommentBlock }
