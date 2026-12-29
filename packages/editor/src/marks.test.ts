// @vitest-environment jsdom
import { EditorView } from '@codemirror/view'
import { highlightTone } from '@orden/markdown/highlights'
import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import { noteView, shown, turns, typed } from '../test/notes'
import { parsed } from '../test/parsed'
import { loadCompletion } from './modes'
import { highlightSelection, setHighlightColour, toggleHighlight, toggleWrap } from './marking'
import { loadLineCommands } from './line-door'
import { clearFormatting } from './marks'

const PLAIN = highlightTone(null)
const RED = highlightTone(1)
const GREEN = highlightTone(4)
const BLUE = highlightTone(5)
beforeAll(async () => {
  await loadLineCommands()
  await loadCompletion()
})
afterEach(() => setHighlightColour(PLAIN))
const strong = toggleWrap('**')
const italic = toggleWrap('*')
const TABLE = '| x |\n| --- |\n| 1 |'
describe('bold', () => {
  turns(strong, [
    ['a «word» b', 'a **«word»** b'],
    ['a **«word»** b', 'a «word» b'],
    ['a «**word**» b', 'a «word» b'],
    ['a ‸b', 'a **‸**b'],
    ['a **wo‸rd** b', 'a wo‸rd b'],
    ['a __wo‸rd__ b', 'a wo‸rd b'],
    ['***wo‸rd***', '*wo‸rd*'],
    ['***«word»***', '*«word»*'],
    ['*«word»*', '***«word»***'],
    ['«word\n»', '**«word»**\n'],
    ['a« word »b', 'a **«word»** b'],
    ['«**word**\n»', 'word\n'],
    ['a« »b', 'a** **b'],
    ['«**word**»', '«word»'],
    ['a **one «two» three** b', 'a **one** «two» **three** b'],
    ['«# Title\n»next', '# **Title**\nnext'],
    ['«- item\n»- two', '- **item**\n- two'],
    ['«a ^abc123»', '**a** ^abc123'],
    ['«[^1]: a note»', '[^1]: **a note**'],
    ['«> [!NOTE] Title»', '> [!NOTE] **Title**'],
    [
      '«[![Build](https://x.org/b.svg)](https://x.org) builds»',
      '**[![Build](https://x.org/b.svg)](https://x.org) builds**',
    ],
    ['«> [![Build](b.svg)](x) builds»', '> **[![Build](b.svg)](x) builds**'],
    ['«Intro\n\n`npm i` installs it»', '**Intro**\n\n**`npm i` installs it**'],
  ])
})
describe('marks at both ends that belong to two runs (lxorb/orden-issues#3351)', () => {
  turns(italic, [
    ['«*a* *a*»', '«a a»'],
    ['*«a* *a»*', '«a a»'],
    ['«_a_ *b* *c*»', 'a b c'],
    ['«*a* b *c*»', '*a b c*'],
    ['«*a **b*** *c*»', 'a **b** c'],
    ['«*a* *a*\n\n*b*»', 'a a\n\nb'],
    ['«*a* *a*\n\nb»', '*a a*\n\n*b*'],
    ['«*a*» *b*', '«a» *b*'],
    ['«*a* 2*»', 'a* 2'],
    ['«_a_»', '«a»'],
  ])
  turns(strong, [
    ['«**a** **b**»', 'a b'],
    ['«**a** and **b**»', '**a and b**'],
  ])
  turns(toggleWrap('`'), [['«`a` `b`»', 'a b']])
  turns(toggleHighlight(RED), [
    ['«==🔴 a== ==🔴 b==»', 'a b'],
    ['«==a== ==🔴 b==»', '==🔴 a b=='],
  ])
})
describe('a run chosen with one of its marks', () => {
  turns(strong, [
    ['**«a**»', '«a»'],
    ['«**a»**', '«a»'],
    ['x **«a b**» y', 'x «a b» y'],
  ])
  turns(italic, [['*«a*»', '«a»']])
  turns(toggleWrap('~~'), [['~~«a~~»', '«a»']])
})
describe('bold off a part of a run', () => {
  turns(strong, [
    ['a **very «important»** note', 'a **very** important note'],
    ['a __one «two» three__ b', 'a __one__ two __three__ b'],
    ['a __«one» two__ b', 'a one __two__ b'],
    ['**see [[Note]] «now»**', '**see [[Note]]** now'],
    ['**«now» [[Note]] here**', 'now **[[Note]] here**'],
    ['**read [docs](https://x.com) «now»**', '**read [docs](https://x.com)** now'],
    ['**Note («important»)**', '**Note** (important)'],
    ['**(«draft») notes**', '(draft) **notes**'],
    ['**apples, «pears», plums**', '**apples,** pears, **plums**'],
    ['**One «two». Three four**', '**One** two. **Three four**'],
  ])
})
describe('italic, code, strikethrough and underline', () => {
  turns(italic, [
    ['a *wo‸rd* b', 'a wo‸rd b'],
    ['***wo‸rd***', '**wo‸rd**'],
    ['**«word»**', '***«word»***'],
    ['«**word**»', '***word***'],
    ['***«word»***', '**«word»**'],
    ['«***word***»', '**word**'],
    ['*so $x$ «holds»*', '*so $x$* holds'],
    ['*one «two».*', '*one* two.'],
    ['*one, «two», three*', '*one,* two, *three*'],
    ['a _one «two» three_ b', 'a _one_ two _three_ b'],
  ])
  turns(toggleWrap('`'), [
    ['a `co‸de` b', 'a co‸de b'],
    ['«one\n\ntwo»', '`one`\n\n`two`'],
    ['«`one`\n\n`two`»', 'one\n\ntwo'],
  ])
  turns(toggleWrap('~~'), [
    ['a ~~go‸ne~~ b', 'a go‸ne b'],
    ['«- [ ] task\n»x', '- [ ] ~~task~~\nx'],
    ['- ~~«alpha~~\n- beta»', '- ~~alpha~~\n- ~~beta~~'],
  ])
  turns(toggleWrap('<u>', '</u>'), [['«x»', '<u>«x»</u>']])
})
describe('a mark over several blocks goes on the words of each', () => {
  turns(strong, [
    ['«one\ntwo\n\nthree»', '**«one**\n**two**\n\n**three»**'],
    ['**«one**\n\n**two»**', '«one\n\ntwo»'],
    ['«**one**\n\n**two**»', '«one\n\ntwo»'],
    ['«**one\ntwo**»', 'one\ntwo'],
    ['«- a\n- b»\n', '- **a**\n- **b**\n'],
    ['«**a**\n\n**b**»', 'a\n\nb'],
    ['x «a\n\nb» y', 'x **a**\n\n**b** y'],
    ['- **«alpha**\n- **beta»**', '- alpha\n- beta'],
    ['«> a\n>\n> b»', '> **a**\n>\n> **b**'],
    ['«> - a\n> - b»', '> - **a**\n> - **b**'],
    ['«# A\n## B»', '# **A**\n## **B**'],
    ['«# Title\nSome text»', '# **Title**\n**Some text**'],
    ['«He said:\n> Ship it»', '**He said:**\n> **Ship it**'],
    ['«> [!TIP] Title\n> body»', '> [!TIP] **Title\n> body**'],
    ['«---\ntitle: x\n---\n\npara»', '---\ntitle: x\n---\n\n**para**'],
    ['«---\ntitle: x\n---»', '---\ntitle: x\n---'],
    ['«a\n\n[x]: http://u\n\nb»', '**a**\n\n[x]: http://u\n\n**b**'],
    ['«one\ntwo»\n\n```\nco‸de\n```\n\nend', '**«one\ntwo»**\n\n```\nco‸de\n```\n\nend'],
    ['«a ^abc123\n\nb\n\n^own»', '**a** ^abc123\n\n**b**\n\n^own'],
    ...['$$\nx\n$$', '<div>\nb\n</div>', '---', '```\ncode\n```', TABLE].map((other): [string, string] => [
      `«a\n\n${other}\n\nb»`,
      `**a**\n\n${other}\n\n**b**`,
    ]),
  ])
  turns(italic, [
    ['«**a**\n\n**b**»', '***a***\n\n***b***'],
    ['«***a***\n\n***b***»', '**a**\n\n**b**'],
    ['- *«alpha*\n- *beta»*', '- alpha\n- beta'],
    ['- *«alpha*\n- beta»', '- *alpha*\n- *beta*'],
    ['- «alpha\n- *beta»*', '- *alpha*\n- *beta*'],
    ['- «*alpha*\n- beta»', '- *alpha*\n- *beta*'],
  ])
})
describe('a highlight', () => {
  turns(highlightSelection, [
    ['be «careful» here', 'be ==«careful»== here'],
    ['a ==high‸lighted== word', 'a high‸lighted word'],
    ['«# Title\n»next', '# ==Title==\nnext'],
    ['«- a\n- b»', '- ==a==\n- ==b=='],
    ['«a\n\nb»', '==a==\n\n==b=='],
    ['«# Title\nSome text»', '# ==Title==\n==Some text=='],
    ['«> [!NOTE] Title\n> body»', '> [!NOTE] ==Title\n> body=='],
    ['==see [[Note]] «now»==', '==see [[Note]]== now'],
    ['==say "«hello»"==', '==say== "hello"'],
    ['a ==one «two» three== b', 'a ==one== two ==three== b'],
    ['a ==🔴 one «two» three== b', 'a ==🔴 one== ==two== ==🔴 three== b'],
    ['be ==🔴 «careful»== here', 'be ==careful== here'],
    ['- ==«alpha==\n- ==beta»==', '- alpha\n- beta'],
    ['- ==«alpha==\n- beta»', '- ==alpha==\n- ==beta=='],
    ['- «alpha\n- ==beta==»', '- ==alpha==\n- ==beta=='],
  ])
  turns(toggleHighlight(RED), [
    ['be «careful» here', 'be ==🔴 careful== here'],
    ['be ==🔴 «careful»== here', 'be careful here'],
    ['be ==«careful»== here', 'be ==🔴 «careful»== here'],
    ['be ==care‸ful== here', 'be ==🔴 care‸ful== here'],
    ['be ==🔴 care‸ful== here', 'be care‸ful here'],
    ['«a\n\nb»', '==🔴 «a==\n\n==🔴 b»=='],
    ['be «==careful==» here', 'be ==🔴 careful== here'],
    ['a ==one «two» three== b', 'a ==one== ==🔴 two== ==three== b'],
    ['a ==🔴 one «two» three== b', 'a ==🔴 one== two ==🔴 three== b'],
    ['«> a\n>\n> b»', '> ==🔴 a==\n>\n> ==🔴 b=='],
    ['- «==🔴 alpha==\n- beta»', '- ==🔴 alpha==\n- ==🔴 beta=='],
    ['«==alpha==\n\n==beta==»', '==🔴 alpha==\n\n==🔴 beta=='],
    ['- «==🔴 alpha==\n- ==🔴 beta==»', '- alpha\n- beta'],
  ])
  turns(toggleHighlight(GREEN), [['be ==🔴 «careful»== here', 'be ==🟢 careful== here']])
  turns(toggleHighlight(BLUE), [
    ['- «==🔴 alpha==»', '- ==🔵 alpha=='],
    ['- «==🔴 alpha==\n- ==🔴 beta==»', '- ==🔵 alpha==\n- ==🔵 beta=='],
  ])
  test('is written in the colour chosen last', () => {
    setHighlightColour(GREEN)
    const view = noteView('be «careful» here')
    highlightSelection(view)
    expect(view.state.doc.toString()).toBe('be ==🟢 careful== here')
  })
})
describe('a mark started at a caret', () => {
  test.each([
    ['bold', strong, strong, 'be ‸ here', 'be **important**‸ here'],
    ['highlight', toggleHighlight(PLAIN), toggleHighlight(PLAIN), 'be ‸ here', 'be ==important==‸ here'],
    ['red', toggleHighlight(RED), toggleHighlight(RED), 'be ‸ here', 'be ==🔴 important==‸ here'],
  ])('%s takes the words typed next, and the same key steps out', (_what, start, end, note, wanted) => {
    const view = noteView(note)
    start(view)
    typed(view, 'important')
    end(view)
    expect(shown(view.state)).toBe(wanted)
  })
  test('and left empty goes away again, or changes its colour', () => {
    const view = noteView('be ‸ here')
    toggleHighlight(RED)(view)
    toggleHighlight(RED)(view)
    expect(shown(view.state)).toBe('be ‸ here')
    toggleHighlight(RED)(view)
    toggleHighlight(BLUE)(view)
    expect(view.state.doc.toString()).toBe('be ==🔵 == here')
  })
})
describe('clear formatting', () => {
  turns(clearFormatting, [
    ['«**a** *b* ~~c~~ `e` H~2~O x^2^»', 'a b c e H2O x2'],
    ['**keep** «**drop**»', '**keep** drop'],
    ['«see my_file_name.txt and __b__ _i_»', 'see my_file_name.txt and b i'],
    ['«`**b**` **c**»', '**b** c'],
    ['«a **b**\n\n```\n**b** `c`\n```»', 'a b\n\n```\n**b** `c`\n```'],
    ['«* one\n* **two**»', '* one\n* two'],
    ['«a \\*literal\\* *b*»', 'a \\*literal\\* b'],
    ['«so $a*b*c$ and ==d==»', 'so $a*b*c$ and d'],
    ['«be ==🔴 careful== here»', 'be careful here'],
    ['This is **very «important** text», really.', 'This is **very** important text, really.'],
    ['Keep «this and *that» one* there.', 'Keep this and that *one* there.'],
  ])
})
describe('a mark typed over a selection', () => {
  function type(marked: string, character: string, view = noteView(marked)): string {
    const { from, to } = view.state.selection.main
    const plainly = () => view.state.update(view.state.replaceSelection(character), { userEvent: 'input.type' })
    const taken = view.state
      .facet(EditorView.inputHandler)
      .some((handler) => handler(view, from, to, character, plainly))
    if (!taken) view.dispatch(plainly())
    return shown(parsed(view.state))
  }
  test.each(['`', '*', '_', '~', '='])('%s wraps the words, types as itself at a caret and in code', (mark) => {
    expect(type('one «two» three', mark)).toBe(`one ${mark}«two»${mark} three`)
    expect(type('one‸ two', mark)).toBe(`one${mark}‸ two`)
    expect(type('```\none «two»\n```', mark)).toBe(`\`\`\`\none ${mark}‸\n\`\`\``)
    expect(type(`a ${mark}«word»${mark} b`, mark)).toBe(`a ${mark}${mark}«word»${mark}${mark} b`)
  })
  test.each([
    ['one «two» three', '(', 'one («two») three'],
    ['one «two» three', 'x', 'one x‸ three'],
    ['Then «run `npm i`» again', '*', 'Then *«run `npm i`»* again'],
    ['Then «`npm i` runs»', '_', 'Then _«`npm i` runs»_'],
    ['run `«one» two` now', '*', 'run `*‸ two` now'],
    ['run `«one\ntwo»` now', '`', 'run ``‸` now'],
    ['```\nmy_«word»_here\n```', '_', '```\nmy__‸_here\n```'],
    ['«text\n\n```\nco»de\n```', '*', '*‸de\n```'],
    ['«- item»\n', '*', '- *«item»*\n'],
    ['«# Title»\n', '_', '# _«Title»_\n'],
    ['«one\n\ntwo»', '*', '*«one*\n\n*two»*'],
    ['*«one*\n\n*two»*', '*', '**«one**\n\n**two»**'],
  ])('%j and %s', (marked, character, wanted) => {
    expect(type(marked, character)).toBe(wanted)
  })
  test('and the selection keeps the way it points', () => {
    const view = noteView('one two')
    view.dispatch({ selection: { anchor: 7, head: 4 } })
    type('', '*', view)
    expect(view.state.selection.main).toMatchObject({ anchor: 8, head: 5 })
    strong(view)
    expect(view.state.selection.main).toMatchObject({ anchor: 10, head: 7 })
  })
})
