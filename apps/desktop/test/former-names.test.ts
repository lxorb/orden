import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { FORMER_NAMES, formerNames } from '@orden/contracts'
import { ROOT } from './files'

const FORMER = /\b(page|web)\s+notes?\b/gi
const SHOWN =
  /^(README\.md|apps\/[^/]+\/[^/]+\.html|(apps|packages|services)\/.+\.(ts|svelte|js|json|rs|html|md|css|xml|kt|swift))$/
const NOT_SHOWN = /(\.test\.ts|\.snap|\/test\/|\/tests\/|\/fixtures?\/)|^packages\/contracts\/src\/former-names\.ts$/

function formerNamesIn(text: string): string[] {
  return text.split('\n').flatMap((line, at) => [...line.matchAll(FORMER)].map((one) => `${at + 1}: ${one[0]}`))
}
const shown = (): string[] =>
  execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n')
    .filter((path) => SHOWN.test(path) && !NOT_SHOWN.test(path))

describe('the former names of notebooks and web pages', () => {
  test('are looked for in every shipped file, so a checkout without git never passes by finding nothing', () => {
    const paths = shown()
    expect(paths.length).toBeGreaterThan(1000)
    expect(paths).toContain('apps/desktop/src/lib/new-here/src/kind-words.ts')
    expect(paths).toContain('apps/desktop/src-tauri/crates/ai/src/mcp/tools.json')
    expect(paths).toContain('README.md')
  })
  test('are never written again in what the app, the server, the site or the agents show', () => {
    const written = shown().flatMap((path) =>
      formerNamesIn(readFileSync(join(ROOT, path), 'utf8')).map((one) => `${path}:${one}`),
    )
    expect(written, written.join('\n')).toEqual([])
  })
  test('are told apart from the code names that keep them', () => {
    expect(
      formerNamesIn("label: 'New page note'\nisWebNote(path)\nrun('new-web-note')\nA Web  Notes list\npageNotes"),
    ).toEqual(['1: page note', '4: Web  Notes'])
  })
  test('still find the new names when searched for', () => {
    expect(formerNames('pages')).toEqual([...FORMER_NAMES.pages])
    expect(formerNames('web')).toEqual([...FORMER_NAMES.web])
    expect(formerNames('canvas')).toEqual([])
  })
})
