import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, test } from 'vitest'
import { ROOT, SOURCE, walk } from './files'

const LIBRARY = /^(?:cm-|katex-|xterm(?:-|$)|markedContent$)/
const KEPT: Record<string, string> = {
  'kept-size': 'ai-sidebar kept-size.ts adds it through its constant KEPT',
  'task-list-item': 'packages/markdown writes it into the HTML of a task list item',
  'math-inline': 'packages/markdown writes it into the HTML of inline maths',
  'math-block': 'packages/markdown writes it into the HTML of a maths block',
}
const WORD = /-?[A-Za-z_][\w-]*/g
const words = (text: string) => text.match(WORD) ?? []
const literals = (text: string) =>
  [...text.matchAll(/'([^'\\\n]*)'|"([^"\\\n]*)"|`([^`]*)`/g)].map((one) => one[1] ?? one[2] ?? one[3] ?? '')
const spoken = (text: string) => literals(text).flatMap(words)
const UNREAD =
  'no element wears these classes together; a class handed in through a prop other than class, or held in a variable, is not read: write it in class="", class={[...]} or class:'

interface Worn {
  together: Set<string>[]
  anywhere: Set<string>
  built: string[]
  unread: string[]
}
function wornIn(files: Record<string, string>): Worn {
  const worn: Worn = { together: [], anywhere: new Set(), built: [], unread: [] }
  for (const [path, text] of Object.entries(files)) {
    for (const one of text.matchAll(/([A-Za-z_][\w-]*-)\$\{/g)) worn.built.push(one[1] ?? '')
    for (const one of text.matchAll(/classList\.(?:add|toggle|replace)\(([^)]*)\)/g))
      spoken(one[1] ?? '').forEach((word) => worn.anywhere.add(word))
    if (!path.endsWith('.svelte')) {
      for (const one of text.matchAll(/class(?:Name)?=\\?["']([^"'\\]*)|\bclass(?:Name)?\s*:\s*['"`]([^'"`]*)/g))
        worn.together.push(new Set(words((one[1] ?? one[2] ?? '').replace(/\$\{[^}]*\}/g, ' '))))
      for (const one of text.matchAll(/\bclassName\s*=\s*([^;\n]+)/g)) worn.together.push(new Set(spoken(one[1] ?? '')))
      continue
    }
    const markup = text.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '')
    for (const tag of markup.matchAll(
      /<[A-Za-z][\w.:-]*((?:[^>"'{]|"[^"]*"|'[^']*'|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*)>/g,
    )) {
      const attributes = tag[1] ?? ''
      if (/\bclass=\{\s*\{/.test(attributes)) worn.unread.push(`${path}: class={{ ... }}, whose keys are not read`)
      const classes = new Set<string>()
      for (const one of attributes.matchAll(/\bclass="([^"]*)"/g)) {
        const value = one[1] ?? ''
        words(value.replace(/\{[^}]*\}/g, ' ')).forEach((word) => classes.add(word))
        for (const held of value.matchAll(/\{([^}]*)\}/g)) spoken(held[1] ?? '').forEach((word) => classes.add(word))
      }
      for (const one of attributes.matchAll(/\bclass=\{((?:[^{}]|\{[^{}]*\})*)\}/g))
        spoken(one[1] ?? '').forEach((word) => classes.add(word))
      for (const one of attributes.matchAll(/\bclass:([\w-]+)/g)) classes.add(one[1] ?? '')
      if (classes.size) worn.together.push(classes)
    }
  }
  return worn
}
function globals(css: string): string[] {
  const found: string[] = []
  for (let at = css.indexOf(':global('); at >= 0; at = css.indexOf(':global(', at + 1)) {
    let depth = 0
    let end = at + 7
    for (; end < css.length; end++) {
      if (css[end] === '(') depth++
      if (css[end] === ')' && --depth === 0) break
    }
    found.push(css.slice(at + 8, end))
  }
  return found
}
function compounds(selector: string): string[][] {
  return selector
    .replace(/\[[^\]]*\]/g, '')
    .replace(/::?[\w-]+(\((?:[^()]|\([^()]*\))*\))?/g, (pseudo) => {
      const inner = /^:(?:is|where|not|has|global)\((.*)\)$/.exec(pseudo)?.[1]
      return inner === undefined ? '' : ` ${inner.replace(/,/g, ' ')} `
    })
    .split(/[\s>+~,]+/)
    .map((compound) => [...compound.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((one) => one[1] ?? ''))
    .filter((compound) => compound.length > 0)
}
function unworn(files: Record<string, string>, kept: Record<string, string> = KEPT): string[] {
  const worn = wornIn(files)
  const free = (name: string) =>
    LIBRARY.test(name) || worn.anywhere.has(name) || worn.built.some((prefix) => name.startsWith(prefix))
  const dead = Object.entries(files).flatMap(([path, text]) => {
    if (!path.endsWith('.svelte')) return []
    const style = [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)]
      .map((part) => (part[1] ?? '').replace(/\/\*[\s\S]*?\*\//g, ''))
      .join('\n')
    return globals(style).flatMap((selector) =>
      compounds(selector)
        .filter((names) => !(names.join('.') in kept))
        .filter((names) => !worn.together.some((classes) => names.every((name) => classes.has(name) || free(name))))
        .map((names) => `${path}: :global(${selector}) names .${names.join('.')}`),
    )
  })
  return [...new Set([...worn.unread, ...dead])]
}

describe('a class a :global() rule names', () => {
  const styled = (rule: string) => `<style>\n  .row ${rule} {\n    color: red;\n  }\n</style>\n`
  const base = {
    'Avatar.svelte': '<button class="avatar" class:orden-picture={pressed}></button>',
    'Hint.svelte': '<p class="hint"></p><div class="row"></div>',
    'keys.ts': "if (event.key === 'Escape') say('application')",
  }
  test('is told apart when no element wears it, or no element wears it with the classes beside it', () => {
    const dead = {
      'D1.svelte': styled(':global(.gone)'),
      'D2.svelte': styled(':global(.avatar.gone)'),
      'D3.svelte': styled(':global(.avatar .gone)'),
      'D4.svelte': styled(':global(:is(.gone, .avatar))'),
      'D5.svelte': styled(':global(.row :global(.gone))'),
      'R1.svelte': styled(':global(.avatar.pressable)'),
      'R2.svelte': styled(':global(.hint.ok)'),
      'H1.svelte': styled(':global(.application)'),
      'H2.svelte': styled(':global(.avatar.Escape)'),
    }
    expect([...new Set(unworn({ ...base, ...dead }).map((line) => line.split(':')[0]))]).toEqual(Object.keys(dead))
  })
  test('is worn by an element of markup, a class: directive, a class array, a script or a string of markup', () => {
    const live = {
      'L1.svelte': `<script>row.classList.add('lifted')</script>${styled(':global(.lifted)')}`,
      'L2.svelte': `<div class="base" class:on={on}></div>${styled(':global(.base.on)')}`,
      'L3.svelte': `<div class={['base3', on && 'on3']}></div>${styled(':global(.base3.on3)')}`,
      'L4.svelte': `<div class="base4 {on ? 'on4' : ''}" class:big={big}></div>${styled(':global(.base4.on4.big)')}`,
      'L5.svelte': `<Child class="handed" />${styled(':global(.handed), :global(.cm-gutters), :global(.xterm)')}`,
      'tip.ts': "tip.className = me ? 'tip is-me' : 'tip'\nmount(Badge, { props: { class: 'badge wide' } })",
      'L6.svelte': styled(':global(.tip.is-me), :global(.badge.wide), :global(.hint.kept)'),
    }
    expect(unworn({ ...base, ...live }, { 'hint.kept': 'kept by the probe' })).toEqual([])
  })
  test('fails aloud on a class it cannot read, and says why', () => {
    const unread = {
      'Child.svelte': '<script>let { tone } = $props()</script><span class={tone}></span>',
      'U1.svelte': `<Child tone="toned" />${styled(':global(.toned)')}`,
      'U2.svelte': `<div class={{ keyed: on }}></div>${styled(':global(.keyed)')}`,
    }
    expect(unworn({ ...base, ...unread })).toEqual([
      'U2.svelte: class={{ ... }}, whose keys are not read',
      'U1.svelte: :global(.toned) names .toned',
      'U2.svelte: :global(.keyed) names .keyed',
    ])
  })
  test('in the app is worn by some element, so a renamed class leaves no rule behind that styles nothing', () => {
    const files = Object.fromEntries(
      [SOURCE, join(ROOT, 'packages')].flatMap((dir) =>
        walk(dir, (path) => /\.(svelte|ts|js|mjs|html)$/.test(path) && !path.endsWith('.test.ts'), [
          'node_modules',
          'dist',
        ]).map((path) => [relative(ROOT, path).replace(/\\/g, '/'), readFileSync(path, 'utf8')]),
      ),
    )
    expect(unworn(files), UNREAD).toEqual([])
  })
})
