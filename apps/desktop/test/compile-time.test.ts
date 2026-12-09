import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { compile } from 'svelte/compiler'
import { expect, test } from 'vitest'
import { spent } from '../../../scripts/growth'
import { svelte, walk } from './files'

const SOURCE = fileURLToPath(new URL('../src', import.meta.url))
test('no component takes as long to compile as all the others together', () => {
  const took = new Map<string, number>()
  for (const path of walk(SOURCE, svelte)) {
    const source = readFileSync(path, 'utf8')
    took.set(
      path.slice(SOURCE.length),
      spent(() => compile(source, { filename: path, generate: 'client' })),
    )
  }
  const all = [...took.values()].reduce((sum, one) => sum + one, 0)
  expect([...took].filter(([, one]) => one > all - one)).toEqual([])
}, 300_000)
