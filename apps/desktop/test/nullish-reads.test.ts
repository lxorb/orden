import { readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { ROOT, walk } from './files'

const HERE = fileURLToPath(import.meta.url)
const SKIP = ['node_modules', 'dist', 'target', 'build', '.svelte-kit', 'gen']
const ARROW = /^(async\s*)?(\([^)]*\)|\w+)\s*=>/
const LITERAL = /\?\?\s*(?:''|""|\[\]|\{\}|null|undefined|-?\d+|true|false)\s*(?:\.[A-Za-z_]|===|!==|==(?!=)|&&|\|\|)/
const PY_SET = /^\s*([A-Za-z_]\w*)\s*=\s*f?("""|"|')([\s\S]*?)\2\s*$/gm
const JS_SET = /\bconst\s+([A-Za-z_]\w*)\s*=\s*(`|'|")((?:\\.|(?!\2)[^\\])*)\2/g
function looseNullish(js: string): boolean {
  let depth = 0
  let quote = ''
  for (let at = 0; at < js.length; at++) {
    const one = js[at] ?? ''
    if (quote) {
      if (one === '\\') at++
      else if (one === quote) quote = ''
    } else if ('\'"`'.includes(one)) quote = one
    else if ('([{'.includes(one)) depth++
    else if (')]}'.includes(one)) depth--
    else if (depth === 0 && js.startsWith('??', at) && js[at + 2] !== '=') return true
  }
  return false
}
function looseReads(source: string, python: boolean): string[] {
  const found: string[] = []
  source.split('\n').forEach((line, at) => {
    if (LITERAL.test(line)) found.push(`line ${at + 1}: ${line.trim()}`)
  })
  for (const [, name = '', , said = ''] of source.matchAll(python ? PY_SET : JS_SET)) {
    const value = said.trim()
    if (!looseNullish(value) || ARROW.test(value)) continue
    if (source.includes(python ? `{${name}}` : `\${${name}}`)) found.push(`${name} = ${value}`)
  }
  return found
}
describe('a ?? read into a longer expression', () => {
  test('is in brackets in every drive and test, so `x ?? "".includes(y)` never waits on nothing', () => {
    const files = ['apps', 'packages', 'scripts', 'services'].flatMap((top) =>
      walk(join(ROOT, top), (path) => /\.(py|ts|js|mjs|svelte)$/.test(path) && path !== HERE, SKIP),
    )
    expect(files.length).toBeGreaterThan(400)
    const loose = files.flatMap((path) =>
      looseReads(readFileSync(path, 'utf8'), path.endsWith('.py')).map(
        (one) => `${basename(dirname(path))}/${basename(path)}: ${one}`,
      ),
    )
    expect(loose).toEqual([])
  })
  test('the guard catches what passed every wait before', () => {
    const sheet = `SHEET = "document.getElementById('t')?.textContent ?? ''"\nwait_for(page, f"{SHEET}.includes('x')")\n`
    const ink = `    ink = "store.ink.length ?? -1"\n    wait_for(page, f"{ink} === 2")\n`
    const typed = 'const SAID = "box?.value ?? \'\'"\nawait page.waitForFunction(`${SAID}.includes("x")`)\n'
    expect(looseReads(sheet, true)).toHaveLength(1)
    expect(looseReads(ink, true)).toHaveLength(1)
    expect(looseReads(typed, false)).toHaveLength(1)
    expect(looseReads("ready = held ?? ''.trim()\n", true)).toHaveLength(1)
  })
  test('and lets brackets, whole expressions and functions be', () => {
    const bracketed = `SHEET = "(el?.textContent ?? '')"\nwait_for(page, f"{SHEET}.includes('x')")\n`
    expect(looseReads(bracketed, true)).toEqual([])
    expect(looseReads(`SAID = "() => el?.textContent ?? ''"\npage.evaluate(SAID)\nf"{SAID}"\n`, true)).toEqual([])
    expect(looseReads("const words = (part.data ?? '').split(' ')\n", false)).toEqual([])
    expect(looseReads(`NOTE = "a ?? b"\npage.evaluate(NOTE)\n`, true)).toEqual([])
  })
})
