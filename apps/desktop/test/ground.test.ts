import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { ROOT } from './files'

test('a launch paints the ground of the chosen theme before anything is read, so it never flashes', () => {
  const page = readFileSync(join(ROOT, 'apps/desktop/index.html'), 'utf8')
  const tokens = readFileSync(join(ROOT, 'packages/themes/src/tokens.css'), 'utf8')
  const ground = (scheme: string) =>
    new RegExp(`\\[data-theme='${scheme}'\\] \\{[^}]*--bg:\\s*([^;]+);`).exec(tokens)?.[1] ?? 'none'
  const painted = [...page.matchAll(/([^{}>]*)\{[^{}]*background:\s*([^;]+);/g)].map((one) => [one[1]?.trim(), one[2]])
  expect(painted).toEqual([
    [':where(html)', ground('dark')],
    [":where(html[data-theme='light'])", ground('light')],
  ])
  expect(page).toContain(`<meta name="theme-color" content="${ground('dark')}" />`)
  for (const key of ['orden:theme-scheme', 'orden:ground']) expect(page).toContain(`localStorage.getItem('${key}')`)
  const writer = readFileSync(join(ROOT, 'apps/desktop/src/lib/theme/src/ground.ts'), 'utf8')
  expect(writer).toContain("const KEY = 'orden:ground'")
})
