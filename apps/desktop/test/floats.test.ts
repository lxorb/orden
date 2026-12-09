import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { parse } from 'svelte/compiler'
import { expect, test } from 'vitest'
import { SOURCE, svelte, walk } from './files'

interface Node {
  type?: string
  name?: string
  attributes?: { type: string; name?: string; value?: unknown }[]
}
function* buttons(node: unknown): Generator<Node> {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const one of node) yield* buttons(one)
    return
  }
  const one = node as Node
  if (one.type === 'RegularElement' && one.name === 'button') yield one
  for (const [key, value] of Object.entries(one)) if (key !== 'attributes' && key !== 'parent') yield* buttons(value)
}
function classesOf(node: Node): string[] {
  return (node.attributes ?? []).flatMap((one) => {
    if (one.type === 'ClassDirective' && one.name) return [one.name]
    if (one.type !== 'Attribute' || one.name !== 'class' || !Array.isArray(one.value)) return []
    return (one.value as { type: string; data?: string }[]).flatMap((part) =>
      part.type === 'Text' ? (part.data ?? '').split(/\s+/).filter(Boolean) : [],
    )
  })
}

test('a button floating over a view carries data-float, so every drive shot checks it covers no control', () => {
  const bare: string[] = []
  for (const path of walk(SOURCE, svelte)) {
    const text = readFileSync(path, 'utf8')
    const style = text.slice(Math.max(0, text.lastIndexOf('<style')))
    const floating = [...style.matchAll(/^\s*\.([\w-]+) \{[^}]*z-index: var\(--z-float\)/gm)].map(([, name]) => name)
    if (!floating.length) continue
    for (const button of buttons(parse(text, { modern: true }).fragment)) {
      const named = classesOf(button).find((one) => floating.includes(one))
      if (named && !(button.attributes ?? []).some((one) => one.name === 'data-float'))
        bare.push(`${relative(SOURCE, path)} .${named}`)
    }
  }
  expect(bare).toEqual([])
})
