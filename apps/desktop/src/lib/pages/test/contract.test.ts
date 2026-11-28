import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { inSight } from '../src/sight'

const HERE = join(import.meta.dirname, '..')
const SRC = join(HERE, 'src')
test('the module stands on its own loads only which page note each tab shows, and the rest through doors', () => {
  const api = readFileSync(join(SRC, 'api.ts'), 'utf8')
  const loaded = [...api.matchAll(/^(?:import|export) \{[^}]*\} from '([^']+)'/gm)].map((one) => one[1])
  expect(loaded).toEqual(['./showing.svelte'])
  for (const door of ['loadPages', 'loadNavigator', 'pagesOut', 'pdfTabs']) {
    expect(api).toMatch(new RegExp(`export const ${door} = \\(\\) =>`))
  }
})
describe('the pages in sight', () => {
  const sheets = [0, 1, 2, 3].map((at) => ({ y: at * 1000, height: 900 }))
  test('are the ones the camera reaches, and a screen beyond', () => {
    expect(inSight(sheets, { x: 0, y: 1450, scale: 1 }, 800, 0)).toEqual({ from: 1, to: 2 })
    expect(inSight(sheets, { x: 0, y: 1450, scale: 1 }, 800)).toEqual({ from: 0, to: 3 })
  })
  test('are none when the camera is past them all', () => {
    expect(inSight(sheets, { x: 0, y: 99_000, scale: 1 }, 800)).toEqual({ from: 0, to: 0 })
  })
})
