import { readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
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
    const found = [...walk(SOURCE, code), ...walk(join(ROOT, 'packages'), code, ['node_modules', 'dist', 'test'])]
      .filter((path) => !path.split(sep).includes(BAR))
      .flatMap((path) => bare(relative(ROOT, path), scriptOf(path, readFileSync(path, 'utf8'))))
    expect(found).toEqual([])
  })
})
