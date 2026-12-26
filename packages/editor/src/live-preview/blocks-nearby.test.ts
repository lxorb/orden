import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { syntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState, type TransactionSpec } from '@codemirror/state'
import type { DecorationSet } from '@codemirror/view'
import { describe, expect, test, vi } from 'vitest'
import { blockDecorations, buildBlockDecorations, numberEquations } from './blocks'
import { TocWidget } from './toc'
import { dragFreeze, setDragging } from './dragging'
import { ordenMarkdownExtensions } from '../markdown/extensions'
import { parsed } from '../../test/parsed'
import { growth, GROWS_AT_MOST } from '../../../../scripts/growth'
import { seeded } from '../../test/random'

const looked = vi.hoisted(() => ({ paragraphs: 0 }))
vi.mock('../wikilink/embed', async (original) => {
  const actual = await original<typeof import('../wikilink/embed')>()
  return {
    ...actual,
    embedOfBlock: (...args: Parameters<typeof actual.embedOfBlock>) => {
      looked.paragraphs++
      return actual.embedOfBlock(...args)
    },
  }
})
function state(doc: string, cursor = 0, equations = false) {
  return parsed(
    EditorState.create({
      doc,
      selection: EditorSelection.cursor(cursor),
      extensions: [
        markdown({ base: markdownLanguage, extensions: ordenMarkdownExtensions }),
        dragFreeze,
        numberEquations.of(equations),
        blockDecorations,
      ],
    }),
  )
}
function described(set: DecorationSet, doc: string, read = doc.length): string[] {
  const out: string[] = []
  set.between(0, doc.length, (from, to, value) => {
    if (read < doc.length && from >= read) return
    const widget = value.spec.widget as Record<string, unknown> | undefined
    const fields = widget
      ? Object.entries(widget)
          .filter(([key, field]) => key !== 'from' && key !== 'to' && typeof field !== 'object')
          .map(([key, field]) => `${key}=${String(field)}`)
      : []
    out.push(`${from}-${to} ${widget?.constructor.name ?? ''} ${fields.join(' ')}`)
  })
  return out
}
function widgetsIn(set: DecorationSet): unknown[] {
  const out: unknown[] = []
  set.between(0, Number.MAX_SAFE_INTEGER, (_from, _to, value) => {
    out.push(value.spec.widget)
  })
  return out
}
const TABLE = '| a | b |\n| - | - |\n| 1 | 2 |\n'
function clocked<T>(run: () => T, cost: number): T {
  let now = Date.now()
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => (now += cost))
  try {
    return run()
  } finally {
    clock.mockRestore()
  }
}
const unhurried = <T>(run: () => T): T => clocked(run, 0)
const hurried = <T>(run: () => T): T => clocked(run, 50)
describe('the blocks drawn after an edit', () => {
  test('in a note with a contents list, look again at the list and the edit, and no more', () => {
    const doc = `[toc]\n\n${Array.from({ length: 80 }, (_, i) => `## H${i}\n\npara ${i}\n\n${TABLE}\n`).join('')}`
    let current = state(doc, doc.length)
    const contents = (set: DecorationSet) =>
      widgetsIn(set).filter((widget): widget is TocWidget => widget instanceof TocWidget)
    const titles = [...Array.from({ length: 80 }, (_, i) => (i === 40 ? 'Hrenamed 40' : `H${i}`)), 'Last']
    const wanted = new TocWidget(titles.map((text) => ({ level: 2, text, from: 0 })))
    const before = widgetsIn(current.field(blockDecorations).decorations)
    looked.paragraphs = 0
    const at = doc.indexOf('## H40') + 4
    current = unhurried(() => parsed(current.update({ changes: { from: at, insert: 'renamed ' } }).state))
    current = unhurried(() =>
      parsed(current.update({ changes: { from: current.doc.length, insert: '\n## Last\n' } }).state),
    )
    const after = current.field(blockDecorations).decorations
    expect(looked.paragraphs).toBeLessThan(10)
    expect(widgetsIn(after).filter((widget, index) => widget === before[index])).toHaveLength(80)
    expect(contents(after)).toHaveLength(1)
    expect(contents(after)[0]?.eq(wanted)).toBe(true)
    expect(contents(buildBlockDecorations(current))[0]?.eq(wanted)).toBe(true)
  })
  test('a note shown on its line is drawn again when the lines under it are read as something else', () => {
    const doc = `${'word '.repeat(40)}\n\n![[Note]]\n$$\na\nb\nc\n$$\n\n${'word '.repeat(40)}`
    const at = doc.lastIndexOf('$$')
    const current = parsed(state(doc).update({ changes: { from: at, to: at + 2 }, userEvent: 'delete' }).state)
    const text = current.doc.toString()
    expect(described(current.field(blockDecorations).decorations, text)).toEqual(
      described(buildBlockDecorations(current), text),
    )
  })
  test('only the blocks around the edit are looked at again', () => {
    const doc = Array.from({ length: 60 }, (_, i) => `para ${i}\n\n${TABLE}\n`).join('')
    let current = state(doc, 2)
    current = current.update({ selection: EditorSelection.cursor(3) }).state
    const before = widgetsIn(current.field(blockDecorations).decorations)
    const at = doc.indexOf('| 1 |', doc.indexOf('para 30')) + 3
    const edited = current.update({ changes: { from: at, insert: 'z' } }).state
    const parsedWhole = syntaxTree(edited).length === edited.doc.length
    current = parsed(edited)
    const after = widgetsIn(current.field(blockDecorations).decorations)
    expect(after).toHaveLength(60)
    expect(after.slice(0, 30).filter((widget, index) => widget === before[index])).toHaveLength(30)
    if (parsedWhole) expect(after.filter((widget, index) => widget === before[index])).toHaveLength(59)
    expect(described(current.field(blockDecorations).decorations, current.doc.toString())).toEqual(
      described(buildBlockDecorations(current), current.doc.toString()),
    )
  })
  test('an edit whose parse runs out of time on a busy machine keeps every block', () => {
    const doc = Array.from({ length: 60 }, (_, i) => `para ${i}\n\n${TABLE}\n`).join('')
    let current = state(doc, 2)
    current = current.update({ selection: EditorSelection.cursor(3) }).state
    const before = widgetsIn(current.field(blockDecorations).decorations)
    const at = doc.indexOf('| 1 |', doc.indexOf('para 30')) + 3
    const edited = hurried(() => current.update({ changes: { from: at, insert: 'z' } }).state)
    expect(syntaxTree(edited).length).toBeLessThan(edited.doc.length)
    const pressed = edited.update({ effects: setDragging.of(true) }).state
    const released = pressed.update({ effects: setDragging.of(false) }).state
    const drawn = described(released.field(blockDecorations).decorations, edited.doc.toString())
    current = parsed(edited)
    expect(drawn).toEqual(described(current.field(blockDecorations).decorations, current.doc.toString()))
    const after = widgetsIn(current.field(blockDecorations).decorations)
    expect(after).toHaveLength(60)
    expect(after.slice(0, 30).filter((widget, index) => widget === before[index])).toHaveLength(30)
    expect(described(current.field(blockDecorations).decorations, current.doc.toString())).toEqual(
      described(buildBlockDecorations(current), current.doc.toString()),
    )
  })
  test('an edit inside a long list looks again at the items around it', () => {
    const doc = `# K\n\n${Array.from({ length: 300 }, (_, i) => `- item ${i}\n`).join('')}\n${TABLE}`
    let current = state(doc, 2)
    current = current.update({ selection: EditorSelection.cursor(3) }).state
    const table = widgetsIn(current.field(blockDecorations).decorations)
    const at = doc.indexOf('item 150') + 4
    looked.paragraphs = 0
    current = unhurried(() => parsed(current.update({ changes: { from: at, insert: ' | x\n- [ ] ' } }).state))
    expect(looked.paragraphs).toBeLessThan(10)
    expect(widgetsIn(current.field(blockDecorations).decorations)).toEqual(table)
    expect(described(current.field(blockDecorations).decorations, current.doc.toString())).toEqual(
      described(buildBlockDecorations(current), current.doc.toString()),
    )
  })
  test.each([
    ['', 11, false],
    [' and however late the note is read', 1, true],
    [' and however late the note is read', 7, true],
  ])('are what drawing the whole note again would draw, whatever the edit%s (%i)', (_, seed, busy) => {
    const random = seeded(seed)
    const pieces = [
      TABLE,
      '\n',
      'para *x* [l](y)\n',
      '- a\n',
      '- ![[n]]\n',
      '  - b\n',
      '1. c\n',
      '> q\n',
      '```mermaid\ngraph TD\n```\n',
      '```\n',
      '$$\nx = 1\n$$\n',
      '$$\n',
      '![[note]]\n',
      '# H\n',
      '---\nk: v\n---\n',
      '| c |\n',
      '| - | - |\n',
      '    code\n',
      '<div>\n',
      '[toc]\n',
      '%%',
      '%%\n',
      'x',
      ' word',
      '-',
      '$',
    ]
    for (let round = 0; round < 60; round++) {
      const doc = Array.from({ length: 30 }, () => pieces[random(pieces.length)] ?? '').join('')
      let current = state(doc, 0, round % 2 === 1)
      current = current.update({ selection: EditorSelection.cursor(random(doc.length + 1)) }).state
      for (let step = 0; step < 12; step++) {
        const length = current.doc.length
        const at = random(length + 1)
        const kind = random(4)
        const spread = [random(length + 1), random(length + 1), random(length + 1)].sort((one, other) => one - other)
        const spec: TransactionSpec =
          kind === 0
            ? { selection: EditorSelection.cursor(random(length + 1)) }
            : kind === 1
              ? {
                  changes: spread.map((from, index) => ({
                    from,
                    to: Math.min(from + random(3), spread[index + 1] ?? length),
                    insert: (pieces[random(pieces.length)] ?? '').slice(random(4)),
                  })),
                }
              : {
                  changes: {
                    from: at,
                    to: Math.min(length, at + random(8)),
                    insert: (pieces[random(pieces.length)] ?? '').slice(random(4)),
                  },
                  selection: EditorSelection.cursor(at),
                }
        if (busy) current = hurried(() => current.update(spec).state)
        else current = parsed(current.update(spec).state)
        let end = -1
        current.field(blockDecorations).decorations.between(0, current.doc.length, (from, to) => {
          expect(from, `round ${round} step ${step}`).toBeGreaterThanOrEqual(end)
          end = to
        })
        if (busy && step % 4 < 3) continue
        current = parsed(current)
        const text = current.doc.toString()
        const field = current.field(blockDecorations)
        expect(field.chosen).toBe(true)
        expect(described(field.decorations, text), `round ${round} step ${step}`).toEqual(
          described(buildBlockDecorations(current), text),
        )
      }
    }
  })
  test('are what drawing the whole note would draw as far as its parse has come', () => {
    const doc = Array.from({ length: 400 }, (_, i) => `p ${i}\n\n${TABLE}\n$$\nx${i}\n$$\n\n- a\n`).join('')
    let current = EditorState.create({
      doc,
      selection: EditorSelection.cursor(0),
      extensions: [
        markdown({ base: markdownLanguage, extensions: ordenMarkdownExtensions }),
        dragFreeze,
        blockDecorations,
      ],
    })
    current = current.update({ selection: EditorSelection.cursor(1) }).state
    let short = 0
    const same = (label: string) => {
      const text = current.doc.toString()
      const read = syntaxTree(current).length
      if (read < text.length) short++
      expect(described(current.field(blockDecorations).decorations, text, read), label).toEqual(
        described(buildBlockDecorations(current), text, read),
      )
    }
    for (const share of [0.1, 0.3, 0.6, 1]) {
      current = parsed(current, Math.round(current.doc.length * share))
      same(`parsed to ${share}`)
      current = current.update({ changes: { from: 4, insert: '| x |\n' } }).state
      same(`edited at the top at ${share}`)
      const end = Math.max(0, syntaxTree(current).length - 5)
      current = current.update({ changes: { from: end, insert: '\n$$\n' } }).state
      same(`edited where the parse stops at ${share}`)
    }
    expect(short).toBeGreaterThan(3)
  })
  test('after a replace of every match, are what drawing the whole note would draw', () => {
    const doc = Array.from({ length: 300 }, (_, at) =>
      at % 7 === 0 ? `- a list a ${at}` : at % 11 === 0 ? `$$\na\n$$` : `a b a b ${at}`,
    ).join('\n\n')
    const before = state(doc)
    const changes = [...doc.matchAll(/a/g)].map((one) => ({
      from: one.index,
      to: one.index + 1,
      insert: 'zz',
    }))
    const after = parsed(before.update({ changes }).state)
    const text = after.doc.toString()
    expect(described(after.field(blockDecorations).decorations, text)).toEqual(
      described(buildBlockDecorations(after), text),
    )
  })
  test('a replace of every match is drawn in time that grows with the matches', () => {
    const made = new Map<number, { base: EditorState; spec: TransactionSpec }>()
    const replaced = (lines: number) => {
      let one = made.get(lines)
      if (!one) {
        const doc = Array.from({ length: lines }, (_, at) => `a b a b a ${at}`).join('\n')
        const changes = [...doc.matchAll(/a/g)].map((found) => ({
          from: found.index,
          to: found.index + 1,
          insert: 'zz',
        }))
        one = { base: state(doc), spec: { changes } }
        made.set(lines, one)
      }
      return one.base.update(one.spec).state.field(blockDecorations)
    }
    expect(growth(replaced, 400)).toBeLessThan(GROWS_AT_MOST)
  })
})
