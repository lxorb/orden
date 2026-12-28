import { expect, test } from 'vitest'
import { tagCuts, tagsIn, tagSpans, tagUses } from './tags'

const replaced = (body: string, spans: readonly { from: number; to: number }[], words: string) =>
  [...spans].reverse().reduce((text, { from, to }) => text.slice(0, from) + words + text.slice(to), body)
const LIST =
  '---\ntags: [\n  work, # mine\n  # a comment\n  "b",\n  #\tnone\n  #\u3000none\n  c, #\n  d,\n]\nz: 1\n---\nrest\n'

test('a tag sits where its name does, hash not included', () => {
  expect(tagUses('a #work here')).toEqual([{ tag: 'work', from: 3, to: 7 }])
})
test.each([
  ['a #work/orden/canvas here', 'work/orden', 'a #NEW/canvas here'],
  ['#work/orden and #work/orden/canvas', 'work/orden', '#NEW and #NEW/canvas'],
  ['#work/ordenly', 'work/orden', '#work/ordenly'],
  ['#Work/Orden', 'work/orden', '#NEW'],
  ['#a//b and #a//b/c', 'a/b', '#NEW and #NEW/c'],
  ['#İstanbul trip and #İstanbul/old', 'İstanbul', '#NEW trip and #NEW/old'],
  ['    #include <stdio.h>\n', 'include', '    #include <stdio.h>\n'],
  [LIST, 'work', LIST.replace('work', 'NEW')],
  [LIST, 'none', LIST],
  ['---\ntitle: #work\n---\n#work\n', 'work', '---\ntitle: #work\n---\n#NEW\n'],
  [LIST, 'd', LIST.replace('d,', 'NEW,')],
  [LIST, 'b', LIST.replace('"b"', '"NEW"')],
  [LIST.replaceAll('\n', '\r\n'), 'c', LIST.replace('c,', 'NEW,').replaceAll('\n', '\r\n')],
])('%j with %s renamed is %j', (body, path, after) => {
  expect(replaced(body, tagSpans(body, path), 'NEW')).toBe(after)
})
test.each([
  ['#work', 'work', ''],
  ['words #work words', 'work', 'words words'],
  ['words #work\nmore', 'work', 'words\nmore'],
  ['Tags: #work, #home\n', 'work', 'Tags: #home\n'],
  ['a #work/orden b #work/orden/canvas c', 'work/orden', 'a b c'],
  ['#work/ordenly', 'work/orden', '#work/ordenly'],
  ['> ```css\n> .button { color: #fff; }\n> ```\n', 'fff', '> ```css\n> .button { color: #fff; }\n> ```\n'],
  ['---\ntags:\n  - work\n  - other\n---\n', 'work', '---\ntags:\n  - other\n---\n'],
  ['---\ntags: [work, other]\n---\n', 'work', '---\ntags: [other]\n---\n'],
  ['---\ntags: ["a", "b"]\n---\n', 'a', '---\ntags: ["b"]\n---\n'],
  ["---\ntags: ['a']\n---\n", 'a', '---\ntags: []\n---\n'],
  ['---\ntags:\n  - "a"\n  - b\n---\n', 'a', '---\ntags:\n  - b\n---\n'],
  ['---\ntags: [a, # c\n  b]\n---\n', 'a', '---\ntags: [ # c\n  b]\n---\n'],
])('%j without %s is %j', (body, path, after) => {
  expect(replaced(body, tagCuts(body, path), '')).toBe(after)
})
test('a tag cut from a list over several lines takes no comment with it', () => {
  for (const note of [LIST, LIST.replaceAll('\n', '\r\n')]) {
    const after = replaced(note, tagCuts(note, 'b'), '')
    expect(tagsIn(after)).toEqual(['#work', '#c', '#d'])
    expect(after).toContain('# a comment')
  }
})
test.each<[unknown, ...Parameters<typeof tagsIn>]>([
  [['#work', '#work', '#other'], '#work and #work again, plus #other'],
  [[], '# Heading\n\n## Another'],
  [[], '#42 and a#b'],
  [['#हिन्दी', '#café', '#tag👍'], '#हिन्दी #café #tag👍'],
  [['#2024-review'], '#2024-review #2024'],
  [['#work/orden/canvas/deep/deeper'], '#work/orden/canvas/deep/deeper'],
  [['#a-b', '#c_d', '#e/f'], '#a-b #c_d #e/f'],
  [['#yes', '#also'], '#yes\n```\n#no\n```\n#also'],
  [['#yes', '#also'], 'run `a #no` and #yes, `#not` ``x `#b` y`` #also'],
  [['#x'], '`a\nb` #x `c`'],
  [[], '`a\n#b\nc`'],
  [['#t'], 'a `b\n\nc` #t'],
  [['#t'], '- a `x\n- b` #t'],
  [['#t'], '# A `x\nb` #t'],
  [['#yes', '#too'], '\\` #yes ` #too'],
  [['#yes'], 'Notes\n\n    #include <stdio.h>\n\n#yes'],
  [['#yes'], '- item\n\n      #define X\n#yes'],
  [[], '> words\n>\n>     #no'],
  [['#yes'], 'words\n    #yes'],
  [['#yes'], '````md\n```\n#todo\n```\n````\n#yes'],
  [['#yes'], '```\n~~~\n#no\n```\n#yes'],
  [['#yes'], '```\n``` ts\n#no\n```\n#yes'],
  [['#yes'], '   ```\n#no\n```\n#yes'],
  [['#yes'], 'words\n    ```\n#yes'],
  [['#yes'], '```a`a\n#yes'],
  [['#a', '#b', '#d', '#e'], '**#a** *#b* ~~#d~~ ==#e== call\n'],
  [['#f', '#g'], '| x | y |\n| - | - |\n|#f|#g|\n'],
  [['#in', '#yes'], '> ```\n> #in\n#yes'],
  [['#work', '#orden'], '---\ntags: [work]\n---\n\nwords #orden\n'],
  [['#a', '#b'], '---\r\ntags: [a, b]\r\n---\r\nx\r\n'],
  [['#a', '#b', '#c'], '---\r\ntags:\r\n  - a\r\n  - b\r\n---\r\nx #c\r\n'],
  [['#after'], '> [!example] Button\n> ```css\n> .button { color: #fff; }\n> ```\n> #after\n'],
  [['#yes'], '> ```\n> #no\n> ```\n\n#yes'],
  [['#yes'], '- item\n\n  ```\n  #no\n  ```\n#yes'],
  [['#setup'], '## Setup\n\nSee [setup](#setup) and ![x](#y). Real #setup.\n'],
  [[], 'see https://x.test/?q=#x'],
  [[], '[link](https://x.test/?q=#x)'],
  [[], '<https://x.test/#a> <https://x.test/?a=#b>'],
  [[], 'plain a|#b text'],
  [[], 'code-ish a=#b prose and color=#ff8800'],
  [[], 'snake_#x 3*#y a~#z'],
  [[], '[[Note|#alias]]'],
  [[], '[s](#setup) ![i](#img) and [s](#open'],
  [['#u', '#todo', '#snake_case'], '_#u_ and __#todo__ and _#snake_case_'],
  [['#work/orden', '#other'], '---\ntags: work/orden, other\n---\n\nwords\n'],
  [['#work/orden', '#other'], '---\ntags: [work/orden, other]\n---\n\nwords\n'],
  [['#work/orden', '#other'], '---\ntags:\n  - work/orden\n  - other\n---\n\nwords\n'],
  [['#work/orden'], '---\ntags: [#work/orden]\n---\n\nwords\n'],
  [['#work/orden'], '---\ntag: work/orden\n---\n\nwords\n'],
  [[], '---\nproject: Orden\n---\n\nwords\n'],
  [[], '---\nstatus: done # not a tag\n---\n\nwords\n'],
  [['#project'], '---\ntags:\n  - project # active\n---\n\nwords\n'],
  [['#a'], '---\ntags: [a] # old\n---\n\nwords\n'],
  [['#a', '#b'], '---\ntags: a, b # c\n---\n\nwords\n'],
  [['#project'], '---\r\ntags:\r\n  - project # active\r\n---\r\n'],
  [['#c'], '---\ntitle: "a\ntags: b"\ntag: c\n---\n\nwords\n'],
  [['#a', '#b'], '---\ntags:\n  - a\n\n  - b\n---\n\nwords\n'],
  [['#a', '#b'], '---\ntags:\n  - a\n  # c\n  - b\nother: x\n---\n\nwords\n'],
  [['#a', '#b'], '---\r\ntags:\r\n  - a\r\n\r\n  - b\r\n---\r\n'],
  [['#a'], '---\ntags: [a\nz: b\n---\n'],
])('%j from %j', (expected, ...args) => {
  expect(tagsIn(...args)).toEqual(expected)
})
