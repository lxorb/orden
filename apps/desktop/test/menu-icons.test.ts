import { readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { parse } from 'svelte/compiler'
import ts from 'typescript'
import { describe, expect, test } from 'vitest'
import type { MenuItem } from '../src/lib/ui-kit/src/api'
import { code, ROOT, SOURCE, walk } from './files'

const BAR = 'native-menu'
function scriptOf(path: string, text: string): string {
  if (!path.endsWith('.svelte')) return text
  return [...text.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((one) => one[1]).join('\n')
}
function keysOf(node: ts.ObjectLiteralExpression): Set<string> {
  const keys = new Set<string>()
  for (const one of node.properties) {
    if (ts.isSpreadAssignment(one)) keys.add('...')
    else if (ts.isIdentifier(one.name) || ts.isStringLiteral(one.name)) keys.add(one.name.text)
  }
  return keys
}
function bare(name: string, text: string): string[] {
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true)
  const out: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isObjectLiteralExpression(node)) {
      const keys = keysOf(node)
      const row = keys.has('label') && keys.has('run')
      const marked = keys.has('icon') || keys.has('dot') || keys.has('...')
      if (row && !marked && !keys.has('id')) {
        const { line } = file.getLineAndCharacterOfPosition(node.getStart())
        out.push(`${name}:${line + 1} ${node.getText().replace(/\s+/g, ' ').slice(0, 80)}`)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return out
}

const ICON = /^\s*import (\w+) from 'lucide\/dist\/esm\/icons\/([\w-]+)\.mjs'/gm
const APART = new Set(['Move', 'Remove', 'Open all'])
function iconsOf(name: string, text: string, source: string): [string, string, string][] {
  const lucide = new Map([...source.matchAll(ICON)].map((one) => [one[1] ?? '', one[2] ?? '']))
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true)
  const out: [string, string, string][] = []
  const visit = (node: ts.Node) => {
    if (ts.isObjectLiteralExpression(node)) {
      const keys = new Map<string, ts.Expression>()
      for (const one of node.properties) {
        if (ts.isPropertyAssignment(one) && ts.isIdentifier(one.name)) keys.set(one.name.text, one.initializer)
      }
      const label = keys.get('label')
      const icon = keys.get('icon')
      if (keys.has('run') && label && ts.isStringLiteralLike(label) && icon && ts.isIdentifier(icon)) {
        const { line } = file.getLineAndCharacterOfPosition(node.getStart())
        out.push([label.text, lucide.get(icon.text) ?? icon.text, `${name}:${line + 1}`])
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return out
}
interface Seen {
  type?: unknown
  start?: number
  end?: number
  [key: string]: unknown
}
function nodesOf(root: unknown): Seen[] {
  const out: Seen[] = []
  const seen = new Set<unknown>()
  const visit = (node: unknown) => {
    if (!node || typeof node !== 'object' || seen.has(node)) return
    seen.add(node)
    if (Array.isArray(node)) {
      node.forEach(visit)
      return
    }
    const one = node as Seen
    if (typeof one.type === 'string') out.push(one)
    for (const [key, value] of Object.entries(one)) if (key !== 'metadata') visit(value)
  }
  visit(root)
  return out
}
const MENU_ROLES = new Set(['menuitem', 'menuitemradio', 'menuitemcheckbox'])
function said(element: Seen, name: string): string | null {
  const attributes = (element.attributes ?? []) as Seen[]
  const found = attributes.find((one) => one.type === 'Attribute' && one.name === name)
  const value = Array.isArray(found?.value) ? (found.value as Seen[]) : []
  return value.length ? value.map((one) => (one.type === 'Text' ? String(one.data) : '')).join('') : null
}
const MARKED = /(^|\s)(orden-badge|mark|dot)(\s|$)/
const marks = (element: Seen) =>
  nodesOf(element.fragment).some(
    (one) =>
      one.type === 'Component' ||
      (one.type === 'RegularElement' && (one.name === 'svg' || MARKED.test(said(one, 'class') ?? ''))),
  )
const shown = (one: Seen) => {
  const callee = one.callee as Seen | undefined
  const object = callee?.object as Seen | undefined
  const property = callee?.property as Seen | undefined
  return (
    one.type === 'CallExpression' && object?.name === 'menu' && ['show', 'replace'].includes(String(property?.name))
  )
}
function markup(name: string, text: string): string[] {
  const where = (one: Seen) => `${name}:${text.slice(0, one.start).split('\n').length}`
  const all = nodesOf(parse(text, { modern: true }).fragment)
  const rows = all
    .filter(shown)
    .flatMap((call) => nodesOf(call.arguments))
    .filter((one) => {
      if (one.type !== 'ObjectExpression') return false
      const keys = new Set(
        (one.properties as Seen[]).map((key) =>
          key.type === 'SpreadElement' ? '...' : String((key.key as Seen).name ?? (key.key as Seen).value),
        ),
      )
      return keys.has('label') && keys.has('run') && !['icon', 'dot', '...'].some((key) => keys.has(key))
    })
    .map((one) => `${where(one)} ${text.slice(one.start, one.end).replace(/\s+/g, ' ').slice(0, 80)}`)
  const bare = all
    .filter((one) => one.type === 'RegularElement' && MENU_ROLES.has(said(one, 'role') ?? '') && !marks(one))
    .map((one) => `${where(one)} <${String(one.name)} role="${said(one, 'role') ?? ''}"> without an icon`)
  return [...rows, ...bare]
}
const SOURCES = [...walk(SOURCE, code), ...walk(join(ROOT, 'packages'), code, ['node_modules', 'dist', 'test'])].filter(
  (path) => !path.split(sep).includes(BAR),
)

describe('every menu row has an icon', () => {
  test('a menu row without an icon or a dot is not a MenuItem', () => {
    // @ts-expect-error a row with neither icon nor dot
    const plain: MenuItem = { label: 'Open', run: () => undefined }
    const dotted: MenuItem = { label: 'Away', dot: '#fa0', run: () => undefined }
    expect([plain.label, dotted.label]).toEqual(['Open', 'Away'])
  })
  test('the walk finds a bare row', () => {
    const found = bare('menu.ts', "const rows = [{ label: 'Open', run }, { label: 'Pin', icon: Pin, run }, DIVIDER]")
    expect(found).toHaveLength(1)
    expect(found[0]).toContain("label: 'Open'")
  })
  test('every menu builder gives each row an icon', () => {
    const found = SOURCES.flatMap((path) => bare(relative(ROOT, path), scriptOf(path, readFileSync(path, 'utf8'))))
    expect(found).toEqual([])
  })
  test('the walk finds a bare row or menu item in markup', () => {
    const found = markup(
      'Menu.svelte',
      `<button oncontextmenu={(event) => menu.show(event, [{ label: 'Open', run }, { label: 'Pin', icon: Pin, run }])}></button>
<div role="menu"><button role="menuitem">Open</button><button role="menuitem"><Icon icon={Pin} />Pin</button></div>`,
    )
    expect(found).toHaveLength(2)
    expect(found[0]).toContain("label: 'Open'")
    expect(found[1]).toContain('Menu.svelte:2 <button role="menuitem">')
  })
  test('every menu written in markup gives each row an icon', () => {
    const found = SOURCES.filter((path) => path.endsWith('.svelte')).flatMap((path) =>
      markup(relative(ROOT, path), readFileSync(path, 'utf8')),
    )
    expect(found).toEqual([])
  })
  test('the same row has the same icon in every menu', () => {
    const icons = new Map<string, Map<string, string>>()
    for (const path of SOURCES) {
      const source = readFileSync(path, 'utf8')
      for (const [label, icon, at] of iconsOf(relative(ROOT, path), scriptOf(path, source), source)) {
        if (APART.has(label)) continue
        const seen = icons.get(label) ?? new Map<string, string>()
        if (!seen.has(icon)) seen.set(icon, at)
        icons.set(label, seen)
      }
    }
    const differing = [...icons].filter(([, seen]) => seen.size > 1).map(([label, seen]) => [label, [...seen]])
    expect(differing).toEqual([])
    expect(icons.size).toBeGreaterThan(200)
  })
})
