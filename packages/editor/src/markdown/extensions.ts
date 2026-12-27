import { GFM, parser } from '@lezer/markdown'
import { blockConstructs } from '@orden/markdown/grammar'
import { ReadAgain } from '@orden/markdown/reuse'
import { wordConstructs } from '@orden/markdown/word-grammar'
import { FrontMatter, PercentCommentBlock } from './constructs'

export const ordenMarkdownExtensions = [
  ReadAgain,
  ...wordConstructs,
  PercentCommentBlock,
  FrontMatter,
  ...blockConstructs,
]
export const ordenMarkdownParser = parser.configure([GFM, ...ordenMarkdownExtensions])
