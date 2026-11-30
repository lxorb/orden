import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
const BASE = readFileSync(join(ROOT, 'packages/themes/src/base.css'), 'utf8')
const LIT = ':is(.orden-action, button.orden-setting, .orden-setting.pressable)'
function svelteFiles(): string[] {
  const listed = execFileSync('git', ['ls-files', '-c', '-o', '--exclude-standard', '-z', '--', '*.svelte'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  })
  return listed.split('\0').filter((path) => path.startsWith('apps/desktop/src/'))
}
function openingTags(text: string): string[] {
  const tags: string[] = []
  for (let at = text.indexOf('<'); at >= 0; at = text.indexOf('<', at + 1)) {
    if (!/[a-z]/u.test(text[at + 1] ?? '')) continue
    let depth = 0
    let quote: string | null = null
    let end = at + 1
    for (; end < text.length; end++) {
      const char = text[end]
      if (quote) {
        if (char === quote) quote = null
      } else if (char === '"' || char === "'") quote = depth > 0 ? char : null
      else if (char === '{') depth++
      else if (char === '}') depth--
      else if (char === '>' && depth === 0) break
    }
    tags.push(text.slice(at, end + 1))
  }
  return tags
}
const classOf = (tag: string) => /\sclass="([^"]*)"/u.exec(tag)?.[1]?.split(/\s+/u) ?? []
test('the pointing hand, when chosen, reaches action rows too (lxorb/orden-issues#1911)', () => {
  const rule =
    /:root\[data-pointer='hand'\]\s*:is\(([^{]*?)\s*\):not\(:disabled, \[aria-disabled='true'\]\) \{\s*cursor: pointer;/u.exec(
      BASE,
    )
  const covered = rule?.[1]?.split(/,\s*/u).map((one) => one.trim()) ?? []
  expect(covered).toEqual(expect.arrayContaining(['button', '.orden-setting.pressable', '.orden-action', '.orden-row']))
})
test('every clickable row lights up under the pointer and when pressed (lxorb/orden-issues#1911)', () => {
  expect(BASE).toContain(`${LIT}:hover:not(:disabled, [aria-disabled='true'])`)
  expect(BASE).toContain(`${LIT}:active:not(:disabled, [aria-disabled='true'])`)
  expect(BASE).toMatch(/\.orden-action\.is-danger:hover:not\(:disabled\) \{\s*--row-lit:/u)
})
test('a row that answers a click is a button or says it is pressable, so it gets the light and the hand (lxorb/orden-issues#1911)', () => {
  const files = svelteFiles()
  const unlit = files.flatMap((path) =>
    openingTags(readFileSync(join(ROOT, path), 'utf8'))
      .filter((tag) => classOf(tag).includes('orden-setting') && /\sonclick=/u.test(tag))
      .filter(
        (tag) => !tag.startsWith('<button') && !classOf(tag).includes('pressable') && !tag.includes('class:pressable'),
      )
      .map((tag) => `${path}: ${tag.slice(0, 80)}`),
  )
  expect(files.length).toBeGreaterThan(100)
  expect(unlit).toEqual([])
})
test('a row lights and unlights at once, so moving down a list never shows two rows fading (lxorb/orden-issues#1953)', () => {
  for (const rows of ['.orden-row', LIT]) {
    const rule = new RegExp(`(?:^|\\n)${rows.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')} \\{([^}]*)\\}`, 'u').exec(BASE)
    const fades = /transition:([^;]*);/u.exec(rule?.[1] ?? '')?.[1] ?? ''
    expect(rule).not.toBeNull()
    expect(fades).not.toMatch(/\b(background|color)\b/u)
  }
})
