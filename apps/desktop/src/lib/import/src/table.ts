import { plainWords } from '@orden/markdown/escapes'
import { nameOf } from '../../platform/src/api'
import { recordsOf } from './csv'
import { noteText } from './meta'
import { Names, safeName, withoutNotionId } from './names'
import type { ImportPlan, Planned } from './plan'
import type { Source } from './sources'

const TABLE = /\.(csv|tsv)$/i
export async function readTable(sources: readonly Source[]): Promise<ImportPlan> {
  const names = new Names()
  const files: Planned[] = []
  const skipped: string[] = []
  const paths = new Set(sources.map((one) => one.path.toLowerCase()))
  for (const source of sources) {
    const all = source.path.toLowerCase().replace(/\.csv$/, '_all.csv')
    if (all !== source.path.toLowerCase() && paths.has(all)) {
      skipped.push(source.path)
      continue
    }
    const name = nameOf(source.path).replace(/_all(\.csv)$/i, '$1')
    const stem = safeName(withoutNotionId(name.replace(TABLE, '')))
    const table = recordsOf(await source.text())
    if (!table.columns.length) {
      skipped.push(source.path)
      continue
    }
    const text = noteText(stem, tableOf(table.columns, table.rows))
    files.push({ kind: 'note', path: names.free(`${stem}.md`), text })
  }
  return { format: 'table', files, lost: files.length ? [] : ['There are no rows in this file.'], skipped }
}
export function tableOf(columns: readonly string[], rows: readonly Record<string, string>[]): string {
  const head = `| ${columns.map(cell).join(' | ')} |`
  const rule = `| ${columns.map(() => '---').join(' | ')} |`
  const body = rows.map((row) => `| ${columns.map((one) => cell(row[one] ?? '')).join(' | ')} |`)
  return [head, rule, ...body].join('\n')
}
function cell(value: string): string {
  return plainWords(value.replace(/\s*\n\s*/g, ' ').trim()).replace(/\|/g, '\\|')
}
