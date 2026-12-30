import type { Wikilink } from './links'

interface Base<Type extends string> {
  type: Type
  raw: string
  from?: number
}
interface Said<Type extends string> extends Base<Type> {
  text: string
}
interface Marked<Type extends string> extends Said<Type> {
  tokens: Word[]
}
interface Address<Type extends string> extends Marked<Type> {
  href: string
  title: string | null
}
interface Named<Type extends string> extends Said<Type> {
  link: Wikilink
}
type Html = Said<'html'>
type Checkbox = Base<'checkbox'> & { checked: boolean }
export type Word =
  | Html
  | Checkbox
  | Base<'br'>
  | (Base<'lead'> & { text: string; box: boolean | null })
  | (Base<'done'> & { tokens: Word[] })
  | (Base<'place'> & { from: number; to: number })
  | Said<'words' | 'codespan' | 'emoji'>
  | (Said<'inlineMath'> & { display: boolean })
  | (Base<'footnoteRef'> & { id: string })
  | (Said<'hashtag'> & { name: string })
  | Named<'wikilink'>
  | Marked<'em' | 'strong' | 'del' | 'subscript' | 'superscript'>
  | (Marked<'highlight'> & { tone: number | null })
  | Address<'link' | 'image'>
export interface Item {
  raw: string
  from: number
  text: string
  task: boolean
  checked: boolean
  tokens: Block[]
}
export interface Cell {
  text: string
  tokens: Word[]
}
export type Align = 'center' | 'left' | 'right' | null
export type Paragraph = Marked<'paragraph' | 'text'>
export type List = Base<'list'> & { ordered: boolean; start: number; loose: boolean; items: Item[] }
export type Table = Base<'table'> & { align: Align[]; header: Cell[]; rows: Cell[][] }
export type Code = Said<'code'> & { lang?: string }
export type Definitions = Base<'definitionList'> & { from: number; items: { term: Word[]; details: Word[][] }[] }
export type Quote = Said<'blockquote'> & { tokens: Block[] }
export type Block =
  | Html
  | Checkbox
  | Base<'space' | 'hr' | 'abbrDef' | 'def' | 'toc'>
  | (Base<'sourceLine'> & { line: number })
  | Base<'gap'>
  | (Base<'row'> & { look: 'li' | 'code' | null; tokens: Word[] })
  | Said<'blockMath'>
  | (Base<'footnoteDef'> & { id: string; tokens: Word[] })
  | Named<'embed'>
  | Quote
  | (Marked<'heading'> & { depth: number })
  | Paragraph
  | List
  | Table
  | Code
  | Definitions
type Token = Word | Block
export type Links = ReadonlyMap<string, { href: string; title?: string | null }>
export interface Draw {
  blocks: (tokens: readonly Block[]) => string
  words: (tokens: readonly Word[]) => string
}
type With<Type, One> = One extends { type: string } ? (Type extends One['type'] ? One : never) : never
type Of<Type extends Token['type']> = With<Type, Token>
export type Drawers = {
  [Type in Token['type']]: (token: Of<Type>, draw: Draw) => string
}
export function drawing(drawers: Drawers): Draw {
  const each = (tokens: readonly Token[]): string => {
    let out = ''
    for (const token of tokens) out += (drawers[token.type] as (token: Token, draw: Draw) => string)(token, draw)
    return out
  }
  const draw = { words: each, blocks: each }
  return draw
}
export const said = (tokens: readonly Word[]): string =>
  tokens.map((one) => ('tokens' in one ? said(one.tokens) : 'text' in one ? one.text : '')).join('')
