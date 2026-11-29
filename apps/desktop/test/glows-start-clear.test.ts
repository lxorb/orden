import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { ROOT } from './files'

interface Rule {
  selector: string
  decls: Record<string, string>
}
interface Layer {
  fn: string
  colour: string
}
const PROPS = ['box-shadow', 'filter', 'text-shadow'] as const
const LENGTH = /^-?(\d|\.)|^calc\(/

function split(text: string, by: ',' | ';' | ' '): string[] {
  const out: string[] = []
  let depth = 0
  let part = ''
  for (const char of text) {
    if (char === '(') depth++
    if (char === ')') depth--
    const cut = depth === 0 && (by === ' ' ? /\s/.test(char) : char === by)
    if (cut) {
      if (part.trim()) out.push(part.trim())
      part = ''
    } else part += char
  }
  if (part.trim()) out.push(part.trim())
  return out
}
function rules(css: string): Rule[] {
  const out: Rule[] = []
  const walk = (text: string) => {
    let at = 0
    while (at < text.length) {
      const open = text.indexOf('{', at)
      if (open < 0) return
      const head = text.slice(at, open).trim()
      let depth = 1
      let end = open + 1
      while (end < text.length && depth > 0) {
        if (text[end] === '{') depth++
        else if (text[end] === '}') depth--
        end++
      }
      const body = text.slice(open + 1, end - 1)
      if (head.startsWith('@')) {
        if (!/^@(keyframes|font-face)/.test(head)) walk(body)
      } else if (body.includes('{')) walk(body)
      else {
        const decls: Record<string, string> = {}
        for (const decl of split(body, ';')) {
          const colon = decl.indexOf(':')
          if (colon > 0) decls[decl.slice(0, colon).trim()] = decl.slice(colon + 1).trim()
        }
        for (const selector of split(head, ','))
          out.push({ selector: selector.replace(/:global\(([^)]*)\)/g, '$1'), decls })
      }
      at = end
    }
  }
  walk(css.replace(/\/\*[\s\S]*?\*\//g, ''))
  return out
}
function subject(selector: string): string {
  const last = split(selector.replace(/\s*[>+~]\s*/g, ' '), ' ').pop() ?? ''
  const plain = last.replace(/:(not|is|where|has)\([^)]*\)/g, '')
  const named = /^([a-z][\w-]*)?(\.[\w-]+)?/i.exec(plain)
  const after = /::[\w-]+/.exec(plain)?.[0] ?? ''
  return (named?.[1] ?? '') + (named?.[2] ?? '') + after || last
}
function colourOf(layer: string): string {
  const words = split(layer, ' ').filter((word) => word !== 'inset')
  if (words.length === 1 && words[0]?.startsWith('var(')) return words[0]
  return words.filter((word) => !LENGTH.test(word) && word !== '0').pop() ?? ''
}
function layers(prop: string, value: string | undefined): Layer[] {
  if (value === undefined || value === 'none') return []
  if (prop !== 'filter') return split(value, ',').map((layer) => ({ fn: 'shadow', colour: colourOf(layer) }))
  return split(value, ' ').map((fn) => {
    const name = fn.slice(0, fn.indexOf('('))
    return { fn: name, colour: name === 'drop-shadow' ? colourOf(fn.slice(name.length + 1, -1)) : '' }
  })
}
function hue(colour: string): string {
  const mix = /^color-mix\(in [\w-]+,(.*)\)$/.exec(colour)
  if (mix) {
    const parts = split(mix[1] ?? '', ',').map((part) => split(part, ' ')[0] ?? '')
    return parts.filter((part) => part !== 'transparent').join('+')
  }
  return colour.replace(/\s*\/\s*[\d.]+%?\s*\)$/, ')')
}
function dark(colour: string): boolean {
  if (/^var\(--(shadow-|card-shadow)/.test(colour) || colour === 'black') return true
  const base = hue(colour)
  if (base !== colour) return base.split('+').every(dark)
  const channels = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(colour)
  if (channels) return channels.slice(1).every((channel) => Number(channel) <= 64)
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(colour)?.[1]
  if (!hex) return false
  const full = hex.length === 3 ? hex.replace(/./g, '$&$&') : hex
  return [0, 2, 4].every((start) => parseInt(full.slice(start, start + 2), 16) <= 64)
}
function clashes(prop: string, from: string | undefined, to: string | undefined): boolean {
  const a = layers(prop, from)
  const b = layers(prop, to)
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    const x = a[index]
    const y = b[index]
    if (prop === 'filter') {
      if (x?.fn !== 'drop-shadow' && y?.fn !== 'drop-shadow') continue
      if (!x || !y) return true
      if (x.fn !== y.fn) return true
      if (hue(x.colour) !== hue(y.colour)) return true
      if (x.colour.startsWith('color-mix(') !== y.colour.startsWith('color-mix(')) return true
    } else if (x && y && x.colour !== 'transparent' && y.colour !== 'transparent') {
      if (dark(x.colour) !== dark(y.colour)) return true
    }
  }
  return false
}
function glowsThroughBlack(css: string): string[] {
  const groups = new Map<string, Rule[]>()
  for (const rule of rules(css)) {
    const key = subject(rule.selector)
    groups.set(key, [...(groups.get(key) ?? []), rule])
  }
  const found: string[] = []
  for (const [key, group] of groups) {
    const moves = group.map((rule) => rule.decls.transition ?? rule.decls['transition-property'] ?? '').join(' ')
    for (const prop of PROPS) {
      if (!new RegExp(`(^|[\\s,])(${prop}|all)\\b`).test(moves)) continue
      const states = group.filter((rule) => rule.decls[prop] !== undefined)
      if (states.length === 0) continue
      const values = states.map((rule) => ({ selector: rule.selector, value: rule.decls[prop] }))
      if (!states.some((rule) => rule.selector.trim() === key)) values.push({ selector: key, value: undefined })
      for (const [at, one] of values.entries())
        for (const other of values.slice(at + 1))
          if (clashes(prop, one.value, other.value)) found.push(`${prop}: ${one.selector} <-> ${other.selector}`)
    }
  }
  return found
}
function stylesheets(): { path: string; css: string }[] {
  const listed = execFileSync('git', ['ls-files', '-c', '-o', '--exclude-standard', '-z'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  })
  return listed
    .split('\0')
    .filter((path) => /^(apps\/desktop\/src|packages)\//.test(path) && /\.(svelte|css)$/.test(path))
    .filter((path) => !path.includes('/node_modules/') && existsSync(join(ROOT, path)))
    .map((path) => {
      const text = readFileSync(join(ROOT, path), 'utf8')
      const css = path.endsWith('.css')
        ? text
        : [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1] ?? '').join('\n')
      return { path, css }
    })
}
describe('a hover glow fades in from its own colour, never through black', () => {
  test('a drop shadow that appears from none is caught, as the new-tab sun had it', () => {
    const before = `.option { transition: filter 1s } .option.picked { filter: drop-shadow(0 0 14px color-mix(in srgb, var(--accent) 45%, transparent)) }`
    const after = `.option { filter: drop-shadow(0 0 14px color-mix(in srgb, var(--accent) 0%, transparent)); transition: filter 1s } .option.picked { filter: drop-shadow(0 0 14px color-mix(in srgb, var(--accent) 45%, transparent)) }`
    expect(glowsThroughBlack(before)).toHaveLength(1)
    expect(glowsThroughBlack(after)).toEqual([])
  })
  test('a drop shadow that changes notation is caught too', () => {
    const css = `.a { filter: drop-shadow(0 0 4px transparent); transition: filter 1s } .a:hover { filter: drop-shadow(0 0 4px color-mix(in srgb, var(--accent) 40%, transparent)) }`
    expect(glowsThroughBlack(css)).toHaveLength(1)
  })
  test('a dark shadow layer that turns into a coloured ring is caught, a new ring layer is not', () => {
    const before = `.node { box-shadow: var(--shadow-sm); transition: box-shadow 1s } .node.picked { box-shadow: 0 0 0 1px var(--accent), var(--shadow-md) }`
    const after = `.node { box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 0%, transparent), var(--shadow-sm); transition: box-shadow 1s } .node.picked { box-shadow: 0 0 0 1px var(--accent), var(--shadow-md) }`
    const added = `.card { transition: box-shadow 1s } .card:hover { box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 30%, transparent) }`
    expect(glowsThroughBlack(before)).toHaveLength(1)
    expect(glowsThroughBlack(after)).toEqual([])
    expect(glowsThroughBlack(added)).toEqual([])
  })
  const sheets = stylesheets()
  test('the scan reads the app and theme stylesheets', () => {
    const moving = sheets.filter(({ css }) => /transition[^;]*\b(box-shadow|filter)\b/.test(css))
    expect(moving.length).toBeGreaterThan(25)
  })
  test('no stylesheet lets a glow pass through black', () => {
    const wrong = sheets.flatMap(({ path, css }) => glowsThroughBlack(css).map((one) => `${path}: ${one}`))
    expect(wrong).toEqual([])
  })
})
