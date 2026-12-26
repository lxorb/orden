import { GFM, parser } from '@lezer/markdown'
import { blockConstructs } from '@orden/markdown/grammar'
import { ReadAgain } from '@orden/markdown/reuse'
import { Footnote, FrontMatter, Hashtag, Highlight, InlineMath, PercentComment, Wikilink } from './constructs'

export const ordenMarkdownExtensions = [
  ReadAgain,
  Wikilink,
  PercentComment,
  Highlight,
  InlineMath,
  Footnote,
  Hashtag,
  FrontMatter,
  ...blockConstructs,
]
export const ordenMarkdownParser = parser.configure([GFM, ...ordenMarkdownExtensions])
