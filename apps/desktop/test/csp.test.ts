import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { CSP, EMBEDS_PAGES, META_CSP } from '../src/csp'

const read = (path: string) => readFileSync(join(import.meta.dirname, path), 'utf8')
const SECURITY = (
  JSON.parse(read('../src-tauri/tauri.conf.json')) as {
    app: { security: { csp: string; dangerousDisableAssetCspModification?: string[] } }
  }
).app.security
const SHOWS_TABS = read('../index.html')
const PAGES = [
  SHOWS_TABS,
  ...['quick-add', 'handoff', 'pass', 'chat', 'todo', 'track'].map((name) => read(`../${name}.html`)),
]
const START = read('../src/start-whole.js')
const directives = new Map(META_CSP.split('; ').map((one) => [one.split(' ')[0] ?? '', one.split(' ').slice(1)]))
const said = (name: string) => directives.get(name) ?? []
const hashOf = (text: string) =>
  `'sha256-${createHash('sha256').update(text.replace(/\r\n?/g, '\n')).digest('base64')}'`

describe('the content policy', () => {
  test('is one policy everywhere, before anything a page loads, and frame-ancestors only in the header that can carry it', () => {
    expect(SECURITY.csp).toBe(EMBEDS_PAGES)
    expect(CSP).toBe(`${EMBEDS_PAGES}; frame-ancestors 'none'`)
    expect(read('../vite.config.ts')).toContain("'Content-Security-Policy': CSP")
    for (const page of PAGES) {
      const written = /http-equiv="Content-Security-Policy"\s*content="([^"]*)"/.exec(page)
      expect(written?.[1]?.replace(/\s+/g, ' ').trim()).toBe(page === SHOWS_TABS ? EMBEDS_PAGES : META_CSP)
      expect(page.search(/<(?:script|link|style)\b/)).toBeGreaterThan(written?.index ?? Infinity)
    }
  })
  test('runs only scripts of this app: no inline script but the hashed ones, no handler, none from elsewhere', () => {
    const inline = PAGES.flatMap((page) =>
      [...page.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((found) => hashOf(found[1] ?? '')),
    )
    expect(
      said('script-src')
        .filter((one) => one.startsWith("'sha256-"))
        .sort(),
    ).toEqual([...new Set([...inline, hashOf(START)])].sort())
    expect(START).not.toMatch(/<\/script|<!--/i)
    for (const name of ['default-src', 'script-src', 'worker-src'])
      expect(
        said(name).filter((one) => /^(?:'unsafe-inline'|https?:|data:)/.test(one)),
        name,
      ).toEqual([])
    expect(directives.has('script-src-elem')).toBe(false)
    for (const name of ['script-src-attr', 'object-src', 'base-uri', 'form-action'])
      expect(said(name)).toEqual(["'none'"])
  })
  test('of a shared Pass link is its own, tighter, and stands before anything the page loads', () => {
    const page = read('../pass-link.html')
    const written = /http-equiv="Content-Security-Policy"\s*content="([^"]*)"/.exec(page)
    expect(written?.[1]?.split('; ')).toEqual([
      "default-src 'none'",
      `script-src 'self' ${hashOf(START)}`,
      ...['style-src', 'connect-src', 'img-src', 'font-src'].map((one) => `${one} 'self'`),
      ...['object-src', 'base-uri', 'form-action'].map((one) => `${one} 'none'`),
    ])
    expect(page.search(/<(?:script|link|style)\b/)).toBeGreaterThan(written?.index ?? Infinity)
  })
  test('lets the one document that shows web tabs embed a page, in the same words but for that', () => {
    const words = EMBEDS_PAGES.split('; ')
    expect(words.filter((one) => !META_CSP.split('; ').includes(one))).toEqual(["object-src 'self'"])
    expect(words).toHaveLength(META_CSP.split('; ').length)
  })
  test('reaches plain http on this machine only, by name and by address, in words every browser takes', () => {
    const plain = said('connect-src').filter((one) => /^(?:http|ws):/.test(one))
    for (const host of ['localhost', '127.0.0.1']) expect(plain).toContain(`http://${host}:*`)
    expect(
      plain.filter((one) => !/^(?:http|ws):\/\/(?:localhost|127\.0\.0\.1|[a-z]+\.localhost)(?::\*)?$/.test(one)),
    ).toEqual([])
    expect(CSP).not.toMatch(/\[[0-9a-f:]*]/i)
  })
  test('keeps the styles a running editor writes, also once the bundler has been over it', () => {
    expect(said('style-src').slice(0, 2)).toEqual(["'self'", "'unsafe-inline'"])
    expect(CSP).not.toContain('nonce-')
    expect(SECURITY.dangerousDisableAssetCspModification).toContain('style-src')
  })
})
