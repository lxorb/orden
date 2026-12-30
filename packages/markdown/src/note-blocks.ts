import { bareOf, indentOf, isHeading, LIST_ITEM } from './lead'
import { BLOCK_ID, blockIdOf, blockSpan, idOf, ownLine, rowsOf } from './links'

interface NoteBlock {
  line: number
  text: string
  id: string | null
}
const BLOCK_LABEL = 80
const firstWords = (line: string): string => bareOf(line.replace(BLOCK_ID, '')).trim().slice(0, BLOCK_LABEL)
export function blocksOf(text: string): NoteBlock[] {
  const found: NoteBlock[] = []
  const startedAt = new Map<number, NoteBlock>()
  let current: NoteBlock | null = null
  let run: NoteBlock | null = null
  let after = false
  let listing = false
  const rows = rowsOf(text)
  for (const row of rows) {
    const holding = row.held
    const inside = holding !== null && holding.first !== row.line
    const before = rows[row.line - 1]
    const closed = before?.held
    const bound = holding?.first === row.line ? holding : closed?.last === row.line - 1 ? closed : null
    const turns = !!before && row.quoted !== before.quoted
    const coded = !!before && !inside && !row.code !== !before.code
    const nested = listing && indentOf((bound ? rows[bound.first] : row)?.text ?? '') > 0
    const codeNested = listing && indentOf((row.code ? row : before)?.text ?? '') > 0
    const edge = ((!!bound || turns) && !nested) || (coded && !codeNested)
    if (row.matter || (row.text.trim() === '' && !row.goesOn && !inside)) {
      current = null
      run = null
      after = false
      continue
    }
    const above = run ?? found.at(-1)
    if (above && !row.code && ownLine(row.text)) {
      const { first } = blockSpan(rows, row.line)
      const block = startedAt.get(first) ?? above
      block.id = blockIdOf(row.text)
      continue
    }
    const heading = !row.code && isHeading(row.text)
    const starts = heading || (!row.code && LIST_ITEM.test(row.text)) || after
    if (!current || (starts && !inside) || edge) {
      current = { line: row.line, text: firstWords(row.text), id: null }
      found.push(current)
      startedAt.set(row.line, current)
      run ??= current
      listing = !row.code && !inside && LIST_ITEM.test(row.text)
    }
    after = heading
    const id = idOf(row)
    if (id) current.id = id
  }
  return found
}
