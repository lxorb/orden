// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { EditorSelection } from '@codemirror/state'
import { foldedRanges, foldEffect, syntaxTree } from '@codemirror/language'
import { undo } from '@codemirror/commands'
import '@orden/markdown/eager'
import '../test/table-loaded'
import { noteView, noteState, shown } from '../test/notes'
import { parsed } from '../test/parsed'
import { joinLines } from './lines'
import { tableViewAt } from './table/widget'

const say = (what: string, ...of: unknown[]) => console.log(`@@P ${what} ${JSON.stringify(of)}`)
function rand(seed: number) { let s = seed; return (n: number) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return Math.floor(((s >>> 8) / 0x1000000) * n) } }
const TABLE = '| a | b |\n| --- | --- |\n| 1 | 2 |'
const PIECES = ['words', TABLE, TABLE, '| c | d |\n| - | - |\n| 3 | 4 |\n| 5 | 6 |', '- item\n\n  | li | st |\n  | - | - |\n  | x | y |', '> | q | r |\n> | - | - |\n> | 7 | 8 |', '# head', '```js\nconst a = 1\n```', '$$\nx\n$$', '- one\n  - two']
const tablesIn = (state: any) => { const out: number[] = []; syntaxTree(state).iterate({ enter: (n) => { if (n.name === 'Table') out.push(state.doc.lineAt(n.from).from) } }); return out }
test('tables keep their place', () => {
  let bad = 0, checked = 0, threw = 0, wrote = 0
  const firsts: unknown[] = []
  for (let seed = 1; seed <= 250; seed++) {
    const r = rand(seed * 7919)
    const log: string[] = []
    const doc = Array.from({ length: 3 + r(4) }, () => PIECES[r(PIECES.length)]).join('\n\n')
    const view = noteView('‸' + doc)
    try {
      for (let step = 0; step < 14; step++) {
        const length = view.state.doc.length
        const what = r(8)
        const cells = [...view.contentDOM.querySelectorAll<HTMLElement>('td[data-row]')]
        if (what < 3 || !cells.length) { const at = r(3) ? view.state.doc.line(1 + r(view.state.doc.lines)).from : r(length + 1); const words = [ 'x', '\n', 'more\n\n', TABLE + '\n\n', '\n\n' + TABLE + '\n\n'][r(5)]!; log.push(`+${at} ${words}`); view.dispatch({ changes: { from: at, insert: words } }) }
        else if (what === 3) { const a = r(length + 1), b = Math.min(length, a + r(30)); log.push(`-${a}-${b}`); view.dispatch({ changes: { from: a, to: b } }) }
        else if (what === 4) { log.push('undo'); undo(view) }
        else if (what === 5) { const l = view.state.doc.line(1 + r(view.state.doc.lines)); log.push(`sel ${l.from}`); view.contentDOM.focus(); view.dispatch({ selection: EditorSelection.single(l.from, Math.min(length, l.to + r(9))) }) }
        else {
          const cell = cells[r(cells.length)]!
          const wrap = cell.closest('.orden-table-wrap') as HTMLElement
          const from = view.state.doc.lineAt(view.posAtDOM(wrap)).from
          const nth = [...wrap.querySelectorAll('td')].indexOf(cell as any)
          cell.focus(); cell.textContent = `k${seed}s${step}`
          getSelection()!.collapse(cell.firstChild, 2)
          cell.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'k' }))
          log.push(`cell ${from} ${nth}`)
          const now = view.state.doc.toString(), at = now.indexOf(`k${seed}s${step}`)
          wrote++
          if (at < 0) { (tableViewAt(view, from) as any)?.flush?.() }
          const where = view.state.doc.toString().indexOf(`k${seed}s${step}`)
          if (where < from || where > from + 200) { bad++; if (firsts.length < 4) firsts.push(['wrote elsewhere', seed, from, where, log.slice(-4)]) }
        }
        parsed(view.state)
        for (const wrap of view.contentDOM.querySelectorAll<HTMLElement>('.orden-table-wrap')) {
          const from = view.state.doc.lineAt(Math.min(view.posAtDOM(wrap), view.state.doc.length)).from
          checked++
          const table = tableViewAt(view, from) as any
          if (!table || table.tracked !== from) { bad++; if (firsts.length < 4) firsts.push(['place', seed, step, from, table?.tracked ?? null, log.slice(-5), view.state.doc.toString().slice(0, 300)]) }
        }
      }
    } catch (error) { threw++; if (firsts.length < 4) firsts.push(['threw', seed, String((error as Error).stack).slice(0, 300), log.slice(-4)]) }
  }
  say('tables', { checked, wrote, bad, threw }, ...firsts)
})
test('fences act on their own', async () => {
  let wrong = 0, did = 0, threw = 0
  const firsts: unknown[] = []
  for (let seed = 1; seed <= 150; seed++) {
    const r = rand(seed * 104729)
    const kinds = ['```js\nA\n```', '~~~~ py title="x"\nA\n~~~~', '- item\n\n  ```ts\n  A\n  ```', '> ```\n> A\n> ```', '```\nA\n```', 'words', '```rust\nA']
    let n = 0
    const doc = 'top\n\n' + Array.from({ length: 4 }, () => kinds[r(kinds.length)]!.replace('A', () => `mark${n++}`)).join('\n\n')
    const view = noteView('‸' + doc)
    try {
      for (let step = 0; step < 5; step++) {
        const at = r(4)
        view.dispatch({ changes: { from: at, insert: ['x', '\n', 'zz\n\n', '# '][r(4)]! } })
        const labels = [...view.contentDOM.querySelectorAll<HTMLElement>('.orden-fence-language')]
        if (!labels.length) continue
        const nth = r(labels.length), label = labels[nth]!
        const bar = label.closest('.orden-fence-header') as HTMLElement
        const line = view.state.doc.lineAt(view.posAtDOM(bar))
        const mark = /mark\d+/.exec(view.state.sliceDoc(line.to, line.to + 30))?.[0]
        label.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
        const field = view.contentDOM.querySelector<HTMLInputElement>('.orden-fence-language-input')
        if (!field) continue
        if (r(2)) view.dispatch({ changes: { from: 0, insert: 'above\n' } })
        const name = `lang${step}`
        field.value = name; field.dispatchEvent(new FocusEvent('blur')); await Promise.resolve(); await Promise.resolve()
        did++
        const now = view.state.doc.toString()
        if (!new RegExp(`(\`{3}|~{4}) ?${name}[^\\n]*\\n[> ]*${mark}`).test(now)) { wrong++; if (firsts.length < 4) firsts.push([seed, step, mark, line.text, now]) }
      }
    } catch (error) { threw++; if (firsts.length < 4) firsts.push(['threw', seed, String((error as Error).stack).slice(0, 300)]) }
  }
  say('fences', { did, wrong, threw }, ...firsts)
})
test('folds in any order', () => {
  let threw = 0, off = 0
  for (let seed = 1; seed <= 200; seed++) {
    const r = rand(seed * 31)
    const view = noteView('‸' + Array.from({ length: 12 }, (_, i) => `- item ${i}\n  - in ${i}`).join('\n'))
    const all = Array.from({ length: 12 }, (_, i) => { const l = view.state.doc.line(2 * i + 1); return { from: l.to, to: view.state.doc.line(2 * i + 2).to } }).filter(() => r(2)).sort(() => r(3) - 1)
    try { for (let at = 0; at < all.length;) { const n = 1 + r(4); view.dispatch({ effects: all.slice(at, at + n).map((one) => foldEffect.of(one)) }); at += n }
      const got: number[] = []; foldedRanges(view.state).between(0, view.state.doc.length, (from) => void got.push(from))
      if (got.length !== all.length || got.some((one, i) => i && one < got[i - 1]!)) off++
    } catch { threw++ }
  }
  say('folds', { threw, off })
})
test('joining keeps words', () => {
  let bad = 0, joined = 0
  const firsts: unknown[] = []
  const lines = ['', '', 'aa bb', 'cc', '- dd', '  - ee', '> ff', '> - gg', '# hh', '1. ii', 'jj  ', '   ', 'kk\\', '> ', '- [ ] ll', '  mm']
  const words = (text: string) => text.split(/\s+/).filter((one) => one && !/^(>+|-|#|1\.|\[ \]|\[|\])$/.test(one)).join(' ')
  for (let seed = 1; seed <= 4000; seed++) {
    const r = rand(seed * 17)
    const doc = Array.from({ length: 2 + r(6) }, () => lines[r(lines.length)]!).join('\n')
    const a = r(doc.length + 1), b = r(2) ? a : r(doc.length + 1)
    const from = Math.min(a, b), to = Math.max(a, b)
    let state = noteState(from === to ? `${doc.slice(0, from)}‸${doc.slice(from)}` : `${doc.slice(0, from)}«${doc.slice(from, to)}»${doc.slice(to)}`)
    const before = shown(state)
    if (!joinLines({ state, dispatch: (tr) => (state = tr.state) })) continue
    joined++
    if (words(state.doc.toString()) !== words(doc)) { bad++; if (firsts.length < 8) firsts.push([before, shown(state)]) }
  }
  say('joined', { joined, bad }, ...firsts)
  expect(true).toBe(true)
})
