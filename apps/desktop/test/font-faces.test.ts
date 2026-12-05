import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { woff2Faces, woff2Only } from '../font-faces'

const KATEX = createRequire(import.meta.url).resolve('katex/dist/katex.min.css')
const SOURCES = /src:([^;}]+)/g
describe('a font face in the built apps (lxorb/orden-issues#1998)', () => {
  test('keeps its woff2 and drops the woff and ttf fallbacks no webview loads', () => {
    expect(
      woff2Only(
        'url(fonts/KaTeX_Main-Regular.woff2) format("woff2"),url(fonts/KaTeX_Main-Regular.woff) format("woff"),url(fonts/KaTeX_Main-Regular.ttf) format("truetype")',
      ),
    ).toBe('url(fonts/KaTeX_Main-Regular.woff2) format("woff2")')
    expect(woff2Only("local('Geist'), url(a.ttf) format('truetype'), url(a.woff2) format('woff2')")).toBe(
      "local('Geist'), url(a.woff2) format('woff2')",
    )
  })
  test('with no woff2 stays as it is', () => {
    for (const src of ["local('Noto Naskh Arabic'), local('Tahoma')", 'url(a.ttf) format("truetype")'])
      expect(woff2Only(src)).toBe(src)
  })
  test('every KaTeX face keeps a woff2 that exists, and nothing else', () => {
    const css = readFileSync(KATEX, 'utf8')
    const sources = [...css.matchAll(SOURCES)].map(([, src = '']) => woff2Only(src))
    expect(sources.length).toBeGreaterThan(10)
    for (const src of sources) {
      const files = [...src.matchAll(/url\(([^)]+)\)/g)].map(([, file = '']) => file)
      expect(files, src).toHaveLength(1)
      expect(files[0], src).toMatch(/\.woff2$/)
      expect(existsSync(join(dirname(KATEX), files[0] ?? '')), src).toBe(true)
    }
  })
  test('is changed only inside @font-face', () => {
    const face = {
      value: 'url(a.woff2) format("woff2"), url(a.woff) format("woff")',
      parent: { type: 'atrule', name: 'font-face' },
    }
    const rule = { value: face.value, parent: { type: 'rule' } }
    woff2Faces.Declaration.src(face)
    woff2Faces.Declaration.src(rule)
    expect(face.value).toBe('url(a.woff2) format("woff2")')
    expect(rule.value).toContain('a.woff)')
    expect(readFileSync(join(import.meta.dirname, '../vite.config.ts'), 'utf8')).toContain(
      'plugins: [everyPage, woff2Faces]',
    )
  })
})
