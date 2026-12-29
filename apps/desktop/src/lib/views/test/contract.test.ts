import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import {
  baseMounting,
  baseOpening,
  createDatabase,
  loadViewTab,
  orderMoved,
  pickTemplate,
  rowsCopied,
  startRunner,
  viewTabKind,
} from '../src/api'

const HERE = join(import.meta.dirname, '..')
const SRC = join(HERE, 'src')
test('the module stands on its own loads nothing with it, and the rest through doors', () => {
  const api = readFileSync(join(SRC, 'api.ts'), 'utf8')
  const loaded = [...api.matchAll(/^export \{[^}]*\} from '([^']+)'/gm)].map((one) => one[1])
  expect(loaded).toEqual([])
  const doors = [
    loadViewTab,
    startRunner,
    baseOpening,
    baseMounting,
    rowsCopied,
    createDatabase,
    pickTemplate,
    orderMoved,
  ]
  for (const one of doors) expect(typeof one).toBe('function')
  expect(typeof viewTabKind.open).toBe('function')
  expect(typeof viewTabKind.make).toBe('function')
})
test('every line of a card is as high whatever its glyphs, for the height of a line of cards is reckoned from one card (lxorb/orden-issues#3244)', () => {
  const cards = readFileSync(join(SRC, 'CardsLayout.svelte'), 'utf8')
  expect(cards).toContain('  .title,\n  .prop {\n    line-height: round(1.3em, 1px);\n  }\n')
  expect(cards.match(/line-height:|\n\s+font:/g)).toHaveLength(1)
})
