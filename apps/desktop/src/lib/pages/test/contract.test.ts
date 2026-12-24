import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const HERE = join(import.meta.dirname, '..')
const SRC = join(HERE, 'src')
test('the module stands on its own loads only which notebook each tab shows, and the rest through doors', () => {
  const api = readFileSync(join(SRC, 'api.ts'), 'utf8')
  const loaded = [...api.matchAll(/^(?:import|export) \{[^}]*\} from '([^']+)'/gm)].map((one) => one[1])
  expect(loaded).toEqual(['./showing.svelte'])
  for (const door of ['loadPages', 'loadNavigator', 'pagesOut', 'pdfTabs']) {
    expect(api).toMatch(new RegExp(`export const ${door} = \\(\\) =>`))
  }
})
