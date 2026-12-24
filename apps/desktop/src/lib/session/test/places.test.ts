import { expect, test } from 'vitest'
import { loadWritten } from '../src/api'

const { judged } = await loadWritten()
type Places = Parameters<typeof judged>[0]
const EVERY: readonly Places[] = (['silent', 'named', 'words'] as const).flatMap((key) =>
  (['no store', 'less', 'all'] as const).flatMap((knows) =>
    (['none', 'before', 'since', 'after'] as const).flatMap((row) =>
      [true, false].flatMap((owed) =>
        [true, false].flatMap((settled) => [true, false].map((alike) => ({ key, knows, row, owed, settled, alike }))),
      ),
    ),
  ),
)
const broken = (rule: (at: Places, said: ReturnType<typeof judged>) => boolean) =>
  EVERY.filter((at) => !rule(at, judged(at)))
test.each<[string, Parameters<typeof broken>[0]]>([
  [
    'words in the key show, unless a store that knows more has a row of the tab or was told that they are done with',
    ({ key, knows, row, owed }, { tab }) =>
      key !== 'words' || tab === 'key' || (tab === 'row' ? row !== 'none' : knows === 'less' && !owed),
  ],
  [
    'words in the key of an app that knows no store are the newest',
    ({ key, knows }, { tab }) => knows !== 'no store' || key !== 'words' || tab === 'key',
  ],
  [
    'a row written after its key was is the newest',
    ({ key, knows, row }, { tab }) => knows !== 'all' || row !== 'after' || key === 'silent' || tab === 'row',
  ],
  [
    'owed words that such a key does not say stay apart',
    ({ key, knows, row, owed, alike }, said) =>
      knows !== 'no store' ||
      row === 'none' ||
      !owed ||
      said.tab === 'texts' ||
      said.row === (key === 'words' && alike ? 'stays' : 'apart'),
  ],
  [
    'an owed row goes only when its key names the tab since, or settled it',
    ({ key, knows, row, owed, settled }, said) =>
      said.row !== 'goes' ||
      !owed ||
      row === 'none' ||
      (knows !== 'no store' && (key === 'silent' ? settled : row === 'before')),
  ],
  [
    'a tab shows a row only while the row stays, and never one that is not there',
    ({ row }, said) => !['row', 'texts'].includes(said.tab) || (row !== 'none' && said.row === 'stays'),
  ],
])('%s', (_name, rule) => {
  expect(EVERY).toHaveLength(288)
  expect(broken(rule)).toEqual([])
})
