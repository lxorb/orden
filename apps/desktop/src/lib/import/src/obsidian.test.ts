import type { PickedFile } from '@orden/contracts'
import JSZip from 'jszip'
import { describe, expect, test, vi } from 'vitest'
import { linksFromAppJson, obsidianLinks, vaultMark } from './obsidian'
import { detect, readAs } from './read'
import { insideFolder, sourceOf, sourcesFrom, type Source } from './sources'

const file = (path: string, body = 'x'): Source => sourceOf(path, new TextEncoder().encode(body))
const vault = (...files: Source[]) => readAs('obsidian', [file('.obsidian/app.json', '{}'), ...files])
function textIn(plan: Awaited<ReturnType<typeof readAs>>, path: string): string {
  const found = plan.files.find((one) => one.path === path)
  if (found?.kind !== 'note') throw new Error(`no note at ${path}`)
  return found.text
}
const noteFrom = async (path: string, ...files: Source[]) => textIn(await vault(...files), path)
describe('an Obsidian vault', () => {
  test('says so by its settings folder, before any folder shape', async () => {
    await expect(detect([file('.obsidian/app.json', '{}'), file('A.md', '# A')])).resolves.toBe('obsidian')
    await expect(detect([file('.obsidian/app.json', '{}'), file('pages/A.md', '# A')])).resolves.toBe('obsidian')
    await expect(
      detect([
        file('.obsidian/app.json', '{}'),
        file('Home.md', '# Home'),
        file('Archive/Evernote backup.enex', '<en-export></en-export>'),
        file('Archive/Old.note', '<note/>'),
      ]),
    ).resolves.toBe('obsidian')
    await expect(detect([file('Vault/.obsidian/app.json', '{}'), file('Vault/A.md', '# A')])).resolves.toBe('obsidian')
  })
  test('arrives as its notes, without the settings, the trash or the history beside them', async () => {
    const plan = await vault(
      file('.obsidian/workspace.json', '{}'),
      file('.obsidian/templates.json', '{}'),
      file('.obsidian/snippets/wide.css', 'body {}'),
      file('.obsidian/plugins/dataview/main.js', 'x'),
      file('.trash/Gone.md', '# Gone'),
      file('.DS_Store', 'junk'),
      file('Projects/desktop.ini', 'junk'),
      file('Projects/node_modules/x/README.md', '# x'),
      file('.gitignore', '.obsidian/workspace.json'),
      file('.smart-env/multi/Ideas.ajson', '{}'),
      file('.git/HEAD', 'ref: refs/heads/main'),
      file('.git/objects/ab/cdef', 'blob'),
      file('Projects/Plan.md', '# Plan\n\nSee [[Ideas]]'),
      file('Ideas.md', '# Ideas'),
    )
    const paths = plan.files.map((one) => one.path).sort()
    expect(paths).toEqual(['Ideas.md', 'Projects/Plan.md'])
    expect(plan.format).toBe('obsidian')
  })
  test('leaves an older vault’s settings behind, as the vault list does', async () => {
    const plan = await vault(
      file('Home.md', '# Home'),
      file('Old vault/.obsidian/app.json', '{}'),
      file('Old vault/.obsidian/graph.json', '{}'),
      file('Old vault/Note.md', '# Old'),
    )
    expect(plan.files.map((one) => one.path).sort()).toEqual(['Home.md', 'Old vault/Note.md'])
  })
  test('leaves Orden a mark that it was a vault, and where its templates are', async () => {
    const templates = file('Brain/.obsidian/templates.json', '{"folder":"Extras/Templates","dateFormat":"L"}')
    await expect(vaultMark([templates, file('Brain/A.md')])).resolves.toBe('{"folder":"Extras/Templates"}')
    await expect(vaultMark([file('.obsidian/app.json', '{}'), file('A.md')])).resolves.toBe('{}')
    await expect(vaultMark([file('One/.obsidian/app.json', '{}'), file('Two/A.md')])).resolves.toBeNull()
  })
  test('says how many of its files are in iCloud rather than on this Mac', async () => {
    const plan = await vault(
      file('Home.md', '# Home'),
      file('.Plan.md.icloud', 'bplist00'),
      file('Pictures/.photo.png.icloud', 'bplist00'),
      file('.trash/.Old.md.icloud', 'bplist00'),
    )
    expect(plan.files.map((one) => one.path).sort()).toEqual(['Home.md'])
    expect(plan.lost).toEqual(['2 files are in iCloud rather than on this Mac'])
  })
})
describe('the links a vault writes', () => {
  test('are wikilinks where app.json says nothing', () => {
    expect(linksFromAppJson({})).toBe('wikilink')
    expect(linksFromAppJson(null)).toBe('wikilink')
  })
  test('are read the way Obsidian meant them, a markdown link with no format being the shortest', () => {
    expect(linksFromAppJson({ useMarkdownLinks: true, newLinkFormat: 'relative' })).toBe('relative')
    expect(linksFromAppJson({ useMarkdownLinks: true, newLinkFormat: 'absolute' })).toBe('absolute')
    expect(linksFromAppJson({ useMarkdownLinks: true })).toBe('shortest')
  })
  test('come from app.json in what was picked, and a broken one as the default', async () => {
    await expect(obsidianLinks([file('.obsidian/app.json', '{"useMarkdownLinks":true}')])).resolves.toBe('shortest')
    await expect(obsidianLinks([file('.obsidian/app.json', '{not json')])).resolves.toBe('wikilink')
  })
  test('come from the vault’s own app.json, not an older vault’s that sorts first', async () => {
    const links = await obsidianLinks([
      file('Old vault/.obsidian/app.json', '{"useMarkdownLinks":true}'),
      file('Old vault/Note.md', '# Old'),
      file('.obsidian/app.json', '{}'),
      file('Home.md', '# Home'),
    ])
    expect(links).toBe('wikilink')
    await expect(obsidianLinks([file('Brain/.obsidian/app.json', '{"useMarkdownLinks":true}')])).resolves.toBe(
      'shortest',
    )
  })
})
const table = (link: string) => `| Who | Link |\n| --- | --- |\n| me | ${link} |\n`
const listed = (link: string) => `1. Steps\n    | step | note |\n    | --- | --- |\n    | one | ${link} |\n`
const PRE = '<pre>\n[the plan](Plan.md)\n</pre>\n\n<!-- old: [the plan](Plan.md) -->\n'
const FENCED_ITEM = '1. ```markdown\n   See [the plan](Plan.md)\n   ```\n'
const CAFE = 'Caf\u00e9'.normalize('NFD')
const RESUME = 'R\u00e9sum\u00e9'.normalize('NFD')
type Linked = [what: string, files: string, at: string, body: string, landed?: string]
const LINKED: Linked[] = [
  ['a heading', 'Note.md', 'A.md', 'See [[Note#Setup]], [[Note#Setup|how to]] and ![[Note#Setup]].\n'],
  ['a block', 'Note.md', 'A.md', 'See [[Note#^abc123]].\n'],
  ['a page of a PDF', 'paper.pdf', 'A.md', 'See ![[paper.pdf#page=3]].\n'],
  [
    'a heading of a markdown link',
    'Note name.md',
    'A.md',
    '[setup](Note%20name.md#Setup)\n',
    '[[Note name#Setup|setup]]\n',
  ],
  ['the folder that says which is meant', 'Home/Do.md|Work/Do.md', 'A.md', 'See [[Work/Do]].\n'],
  ['that folder in a markdown link', 'Home/Do.md|Work/Do.md', 'A.md', 'See [w](Work/Do.md).\n', 'See [[Work/Do|w]].\n'],
  ['that folder of a picture, and its size', 'Home/p.png|Work/p.png', 'A.md', '![[Work/p.png|200]]\n'],
  ['a note at the top past its namesake', 'Index.md|P/Index.md', 'P/A.md', '[Home](../Index.md), or [[Index|here]]\n'],
  ['a name two notes share', 'E/All/LaTeX.md|C/LaTeX.md', 'P/b.md', '- [[LaTeX]]\n- [[LaTeX|tex]]\n'],
  ['its own spelling first', 'Q/fusion.md', 'P/Fusion.md', '- [[fusion|Fusion]]\n', '- [[Q/fusion|Fusion]]\n'],
  [
    'its own spelling first, the other way',
    'P/Fusion.md',
    'Q/fusion.md',
    'By [[Fusion]]\n',
    'By [[P/Fusion|Fusion]]\n',
  ],
  [
    'what Orden would read as another note',
    'E/T/Blur.md|E/P/blur.md',
    'P/J.md',
    '- ![[Blur#Usage]]\n',
    '- ![[T/Blur#Usage]]\n',
  ],
  ['a slash as the top of the vault', 'Plan.md|N/Plan.md|i.png', 'N/H.md', 'See [x](/Plan.md) and ![[/i.png]].\n'],
  ['words with escaped brackets', 'Intro.md', 'H.md', 'See [\\[1\\] Intro](Intro.md).\n'],
  ['a code fence', 'Kit.md', 'A.md', 'E:\n\n```markdown\n[the kit](Kit.md) and [[kit#Tent]]\n```\n'],
  ['inline code', 'Kit.md', 'A.md', 'Write `[the kit](Kit.md)` or ``[[kit#Tent]]`` to link [[Kit]].\n'],
  ['a fence left open', 'Kit.md', 'A.md', '~~~\n[[kit]]\n'],
  ['an indented block', 'Kit.md', 'A.md', 'E:\n\n    See [the kit](Kit.md)\n\n    and [[kit]]\n\nDone.\n'],
  ['a fence in a callout', 'Kit.md', 'A.md', '> [!example]\n> ~~~\n> [[kit]]\n> ~~~\n'],
  ['a fence in a list item', 'Plan.md', 'A.md', '# A\n\n1. Write:\n    ~~~md\n    See [the plan](Plan.md)\n    ~~~\n'],
  ['a fence behind a tab', 'Plan.md', 'A.md', '# A\n\n- Write:\n\t~~~\n\tSee [the plan](Plan.md)\n\t~~~\n'],
  [
    'words after a fence in an item',
    'Plan.md',
    'A.md',
    `${FENCED_ITEM}   [p](Plan.md)\n`,
    `${FENCED_ITEM}   [[Plan|p]]\n`,
  ],
  ['code after a lone backtick', 'Plan.md', 'N/A.md', 'Press (`) here.\n\nIn code: `[the plan](Plan.md)` it is.\n'],
  [
    'words after a lone backtick',
    'P/S 2.png',
    'N/A.md',
    'A (`).\n\n![](S%202.png)\n\n`x`\n',
    'A (`).\n\n![](../P/S%202.png)\n\n`x`\n',
  ],
  [
    'words after an open fence in a callout',
    'P/p.png',
    'N/A.md',
    '> ```\n> code\n\n![](p.png)\n',
    '> ```\n> code\n\n![](../P/p.png)\n',
  ],
  ['a tilde fence with Windows line ends', 'P/p.png', 'N/A.md', '~~~\r\n![](p.png)\r\n~~~\r\n'],
  ['a table cell', 'Plan.md', 'A.md', table('[the plan](Plan.md)'), table('[[Plan\\|the plan]]')],
  ['a table cell already escaped', 'Plan.md', 'A.md', table('[[plan\\|the plan]]')],
  ['a table under a list item', 'Plan.md', 'A.md', listed('[the plan](Plan.md)'), listed('[[Plan\\|the plan]]')],
  ['a table under a tab', 'Plan.md', 'A.md', '- S\n\t| a | b |\n\t| --- | --- |\n\t| 1 | [[Plan\\|p]] |\n'],
  ['a list right after a table', 'Plan.md', 'L.md', `${table('x')}- see [[Plan|the plan]]\n`],
  ['a heading right after a table', 'Plan.md', 'L.md', `${table('x')}## Next [[Plan|again]]\n`],
  [
    'words right after a callout with a table',
    'Plan.md',
    'L.md',
    '> | a | b |\n> |---|---|\n> | 1 | 2 |\nThen [[Plan|p]].\n',
  ],
  ['a block of maths', 'j.md', 'A.md', '$$\nA[i](j) = 1\n$$\n'],
  [
    'maths in a line, not a price',
    'y.md',
    'A.md',
    '$f[x](y)$ be, for $5 or [y](y.md).\n',
    '$f[x](y)$ be, for $5 or [[y]].\n',
  ],
  [
    'a <pre> block and a comment',
    'Plan.md',
    'A.md',
    `${PRE}\n[p](Plan.md) <!-- open [p](Plan.md)\n`,
    `${PRE}\n[[Plan|p]] <!-- open [[Plan|p]]\n`,
  ],
  [
    'a picture inside a link',
    'a/p.png',
    'A.md',
    '[![b](p.png)](https://example.com)\n',
    '[![b](a/p.png)](https://example.com)\n',
  ],
  [
    'a picture inside a link to a note',
    'a/p.png|Plan.md',
    'A.md',
    '[![c](p.png)](Plan.md)\n',
    '[![c](a/p.png)](Plan.md)\n',
  ],
  ['a percent sign in a name', 'a/Up 10%.png', 'N/A.md', '![chart](../a/Up%2010%25.png)\n'],
  ['a percent sign beside its escape', '50% off.md|50%25 off.md', 'A.md', 'See [[50%25 off]].\n'],
  ['a hash in a name', 'C.md|C# basics.md', 'A.md', 'See [basics](C%23%20basics.md).\n'],
  ['brackets in a name', 'P/S (1).png', 'N/A.md', '![](S%20(1).png)\n', '![](../P/S%20%281%29.png)\n'],
  ['a bracket alone in a name', '1) Intro.pdf', 'H.md', 'Read [the intro](1%29%20Intro.pdf) first.\n'],
  ['a bracket left open in a name', '(draft scan.png', 'H.md', '![scan](%28draft%20scan.png)\n'],
  [
    'square brackets in a name',
    '[D] Plan.md',
    'H.md',
    'See [the draft](%5BD%5D%20Plan.md).\n',
    'See [the draft]([D]%20Plan.md).\n',
  ],
  ['brackets in the words', 'P/p.png', 'N/A.md', '![see [1]](p.png)\n', '![see [1]](../P/p.png)\n'],
  ['a wikilink before brackets', 'Plan.md', 'A.md', 'See [[Plan]](draft).\n'],
  ['a note past a canvas of its name', 'Plan.canvas|Plan.md', 'H.md', 'Next: [[Plan]]\n'],
  ['a note and a file of one name', 'A/Report.pdf|N/Report.md', 'H.md', 'Read [[Report]] and [[Report.pdf]]\n'],
  [
    'a note named like a file',
    'P.pdf.md',
    'A.md',
    '[[P.pdf]] and [it](P.pdf)\n',
    '[[P.pdf.md|P.pdf]] and [[P.pdf.md|it]]\n',
  ],
  ['a note not written yet', 'F/Budget.xlsx|Diagram.png', 'H.md', 'Write up [[Budget]] and ![[Diagram]] later.\n'],
  [
    'a folder with no such note',
    'C/Beta/Who.md',
    'A.md',
    'Call [[C/Acme/Who]], [them](C/Acme/Who.md) or [[Beta/Who]].\n',
  ],
  ['the case it was written in', 'Plan.md', 'H.md', 'See the [[plan]] for details.\n'],
  ['escaped markdown', 'Notes.md', 'H.md', 'Write it as \\[label\\](Notes.md) to show the syntax.\n'],
  ['an escaped wikilink beside a real one', 'Why?.md', 'H.md', 'Type \\[[Why?]] to link to it, or [[Why?]].\n'],
  [
    'words over two lines',
    'a/c.png|P/Q.md',
    'N/A.md',
    '![sales\nboard](c.png)\n\n[the\nplan](Q.md)\n',
    '![sales\nboard](../a/c.png)\n\n[the\nplan](../P/Q.md)\n',
  ],
  ['no link over a blank line', 'P/Plan.md', 'H.md', 'An open [bracket\n\nand then](Plan.md) more.\n'],
  [
    'a reference',
    'N/Why?.png|N/Q?.md',
    'N/A.md',
    '![why][w], [q][n]\n\n[w]: Why%3F.png\n[n]: <Q%3F.md> "The q"\n[^1]: Why%3F.png\n',
  ],
  [
    'a reference found by its name',
    'a/c.png',
    'N/A.md',
    '![chart][c]\n\n[c]: c.png\n',
    '![chart][c]\n\n[c]: ../a/c.png\n',
  ],
  [
    'words under a property with a backtick',
    'a/p.png',
    'N/A.md',
    '---\nt: `n roll\n---\n![](p.png) `i`\n',
    '---\nt: `n roll\n---\n![](../a/p.png) `i`\n',
  ],
  ['a relative path to the top', 'Plan.md|P/Plan.md', 'P/A.md', 'See [[../Plan]].\n', 'See [[/Plan]].\n'],
  ['a rooted path to the top', 'Plan.md|P/Plan.md', 'P/A.md', 'See [[/Plan|the plan]].\n'],
  [
    'accents a Mac wrote apart',
    `${CAFE}.md|${CAFE}.png`,
    'D.md',
    '[[Caf\u00e9]], [[caf\u00e9]], [[Caf\u00e9|c]], ![[Caf\u00e9.png]]\n',
  ],
  [
    'accents apart, found by a link typed whole',
    `A/${RESUME}.pdf`,
    'N/J.md',
    '![](R%C3%A9sum%C3%A9.pdf)\n',
    `![](../A/${RESUME}.pdf)\n`,
  ],
  ['a quote at the start of a name', 'Q/"Ship it".md', 'Q/I.md', 'See [["Ship it"]]\n'],
  ['a name that starts like a device', 'Con. Law.md', 'H.md', 'See [[Con. Law]].\n'],
  [
    'names Windows could not hold',
    'Q1: c/What? Now.md|P: one.md|Why?.png',
    'H.md',
    '[[What? Now]], [[P: one|the plain one]] and ![[Why?.png]]\n',
  ],
  ['names that differ by a question mark', 'N/Why?.md|A/Why.md', 'H.md', 'Read [[Why?]] first, then [[Why]].\n'],
]
const AS_MARKDOWN: Linked[] = [
  ['a picture with a size', 'p.png', 'H.md', '![[p.png|300]]\n'],
  ['a bracket alone in a name', '1) I.pdf', 'H.md', 'Read ![[1) I.pdf]]\n', 'Read ![1) I.pdf](1%29%20I.pdf)\n'],
  [
    'the properties',
    'A.md',
    'M.md',
    '---\np: "[[A]]"\n---\nAbout [[A]].\n',
    '---\np: "[[A]]"\n---\nAbout [A](A.md).\n',
  ],
  ['the folder that says which is meant', 'Plan.md|P/Plan.md', 'H.md', '[[P/Plan]]\n', '[P/Plan](P/Plan.md)\n'],
  ['an escaped wikilink', 'P/Plan.md', 'H.md', 'Write \\[[Plan]] to link.\n'],
]
describe('a link in a vault still means what it meant, whatever it is near or named', () => {
  const landed = async (app: string, files: string, at: string, body: string) =>
    textIn(
      await readAs('obsidian', [
        file('.obsidian/app.json', app),
        ...files.split('|').map((path) => file(path)),
        file(at, body),
      ]),
      at,
    )
  test.each(LINKED)('%s', async (_, files, at, body, out = body) => {
    expect(await landed('{}', files, at, body)).toBe(out)
  })
  test.each(AS_MARKDOWN)('%s, when the vault writes markdown links', async (_, files, at, body, out = body) => {
    expect(await landed('{"useMarkdownLinks":true}', files, at, body)).toBe(out)
  })
  test('each of two notes whose names differ only in case', async () => {
    const plan = await vault(file('Home.md', 'See [[todo]] and [[TODO]]\n'), file('TODO.md'), file('todo.md'))
    expect(plan.files.map((one) => one.path)).toEqual(['Home.md', 'TODO.md', 'todo 2.md'])
    expect(textIn(plan, 'Home.md')).toBe('See [[todo 2]] and [[TODO]]\n')
  })
})
const words = (body: string) => new TextEncoder().encode(body)
async function zipped(entries: Record<string, string | Uint8Array>): Promise<Uint8Array> {
  const zip = new JSZip()
  for (const [path, body] of Object.entries(entries)) zip.file(path, body)
  return zip.generateAsync({ type: 'uint8array' })
}
const brainZip = (bytes: Uint8Array) =>
  sourcesFrom([{ name: 'Brain.zip', arrayBuffer: async () => bytes.slice().buffer }])
function picked(path: string, bytes: Uint8Array): PickedFile {
  return {
    name: path.split('/').pop() ?? path,
    webkitRelativePath: path,
    arrayBuffer: async () => bytes.slice().buffer,
  }
}
async function pathsFrom(sources: readonly Source[]): Promise<string[]> {
  const plan = await readAs('obsidian', sources)
  return plan.files.map((one) => one.path).sort()
}
function windowsZip(entries: [Uint8Array, string][]): Uint8Array {
  const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff]
  const u32 = (n: number) => [...u16(n & 0xffff), ...u16(n >>> 16)]
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (bytes: Uint8Array) => {
    let c = 0xffffffff
    for (const b of bytes) c = (table[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const local: number[] = []
  const central: number[] = []
  for (const [name, body] of entries) {
    const data = new TextEncoder().encode(body)
    const sizes = [...u32(crc(data)), ...u32(data.length), ...u32(data.length)]
    const offset = local.length
    local.push(...u32(0x04034b50), ...u16(20), ...u16(0), ...u16(0), ...u32(0), ...sizes)
    local.push(...u16(name.length), ...u16(0), ...name, ...data)
    central.push(...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u32(0))
    central.push(...sizes, ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0))
    central.push(...u32(0), ...u32(offset), ...name)
  }
  const count = u16(entries.length)
  const end = [...u32(0x06054b50), ...u32(0), ...count, ...count]
  return new Uint8Array([...local, ...central, ...end, ...u32(central.length), ...u32(local.length), ...u16(0)])
}
describe('the files in a vault', () => {
  test('keep a text file as the file it is, which a link names by its extension', async () => {
    const plan = await vault(file('Notes.md', 'See ![[filenames.txt]].'), file('filenames.txt', 'one\ntwo'))
    const kept = plan.files.find((one) => one.path === 'filenames.txt')
    expect(kept?.kind).toBe('file')
    expect(plan.files.some((one) => one.path === 'filenames.md')).toBe(false)
  })
  test('keep when each note and picture was written when the vault is picked as a folder', async () => {
    const at = (one: PickedFile, lastModified: number): PickedFile => ({ ...one, lastModified })
    const sources = await sourcesFrom(
      insideFolder([
        picked('Vault/.obsidian/app.json', words('{}')),
        at(picked('Vault/Old.md', words('![[photo.png]]')), 1_600_000_000_000),
        at(picked('Vault/photo.png', words('png')), 1_500_000_000_000),
      ]),
    )
    const plan = await readAs('obsidian', sources)
    const times = Object.fromEntries(plan.files.map((one) => [one.path, one.times?.modified]))
    expect(times).toEqual({
      'Old.md': 1_600_000_000_000,
      'photo.png': 1_500_000_000_000,
    })
  })
  test('keep a Word document whole when the vault is picked as a folder', async () => {
    const docx = await zipped({ '[Content_Types].xml': '<Types/>', 'word/document.xml': '<w:document/>' })
    const sources = await sourcesFrom(
      insideFolder([
        picked('Vault/.obsidian/app.json', words('{}')),
        picked('Vault/Notes.md', words('![[Report.docx]]')),
        picked('Vault/Attachments/Report.docx', docx),
      ]),
    )
    await expect(pathsFrom(sources)).resolves.toEqual(['Attachments/Report.docx', 'Notes.md'])
  })
  test('keep a zip whole beside the note that links it when the vault is picked as a folder', async () => {
    const bytes = await zipped({ 'README.md': '# the code readme', 'src/main.py': 'print(1)' })
    const sources = await sourcesFrom(
      insideFolder([
        picked('Brain/.obsidian/app.json', words('{}')),
        picked('Brain/Projects/Tool.md', words('Code: [[source.zip]]\n')),
        picked('Brain/Projects/source.zip', bytes),
        picked('Brain/README.md', words('# my readme')),
      ]),
    )
    await expect(pathsFrom(sources)).resolves.toEqual(['Projects/Tool.md', 'Projects/source.zip', 'README.md'])
  })
  test('keep a zip whole beside the note that links it when the vault is picked as a zip', async () => {
    const sources = await brainZip(
      await zipped({
        'Brain/.obsidian/app.json': '{}',
        'Brain/Projects/Tool.md': 'Code: [[source.zip]]\n',
        'Brain/Projects/source.zip': await zipped({ 'README.md': '# the code readme', 'src/main.py': 'print(1)' }),
        'Brain/README.md': '# my readme',
      }),
    )
    await expect(pathsFrom(sources)).resolves.toEqual(['Projects/Tool.md', 'Projects/source.zip', 'README.md'])
  })
  test('keep a mind map and a Sketch file whole when the vault is picked as a folder', async () => {
    const sources = await sourcesFrom(
      insideFolder([
        picked('Vault/.obsidian/app.json', words('{}')),
        picked('Vault/Home.md', words('![[Map.xmind]]\n')),
        picked('Vault/Mind/Map.xmind', await zipped({ 'content.json': '[]' })),
        picked('Vault/Design/Logo.sketch', await zipped({ 'document.json': '{}' })),
      ]),
    )
    await expect(pathsFrom(sources)).resolves.toEqual(['Design/Logo.sketch', 'Home.md', 'Mind/Map.xmind'])
  })
  test('arrive from a picked folder holding a note that opens with PK and a broken zip', async () => {
    const sources = await sourcesFrom([
      picked('.obsidian/app.json', words('{}')),
      picked('PKI.md', words('PKI is public key infrastructure.\n')),
      picked('Attachments/placeholder.zip', new Uint8Array()),
      picked('Attachments/cut.zip', words('PK\u0003\u0004 and then nothing')),
    ])
    await expect(pathsFrom(sources)).resolves.toEqual(['Attachments/cut.zip', 'Attachments/placeholder.zip', 'PKI.md'])
    await expect(noteFrom('PKI.md', ...sources)).resolves.toBe('PKI is public key infrastructure.\n')
  })
  test('keep their names, a hash at the end of one included', async () => {
    const hashed = 'Attachments/photo-0123456789abcdef0123456789abcdef.jpg'
    await expect(pathsFrom([file('.obsidian/app.json', '{}'), file(hashed, 'JPG')])).resolves.toEqual([hashed])
  })
  test('keep a dot or a space before the extension, beside a namesake without one', async () => {
    await expect(
      pathsFrom([
        file('.obsidian/app.json', '{}'),
        file('Wait for it....md', '# Suspense\n'),
        file('Draft.md', 'one\n'),
        file('Draft .md', 'two\n'),
      ]),
    ).resolves.toEqual(['Draft .md', 'Draft.md', 'Wait for it....md'])
  })
  test('keep a long name and a double space, so a canvas naming them still finds them', async () => {
    const long =
      'How to Build a Second Brain - A Proven Method to Organize Your Digital Life and Unlock Your Creative Potential'
    const stem = `${'A'.repeat(40)} ${'B'.repeat(60)}`
    const canvas = JSON.stringify({
      nodes: [
        { id: 'a', type: 'file', file: `Clippings/${long}.md` },
        { id: 'b', type: 'file', file: 'Meeting  notes.md' },
      ],
      edges: [],
    })
    await expect(
      pathsFrom([
        file('.obsidian/app.json', '{}'),
        file(`Clippings/${long}.md`, '# Book'),
        file('Meeting  notes.md', '# Meeting'),
        file(`${stem} part one.md`, '1'),
        file(`${stem} part two.md`, '2'),
        file('Board.canvas', canvas),
      ]),
    ).resolves.toEqual([
      `${stem} part one.md`,
      `${stem} part two.md`,
      'Board.canvas',
      `Clippings/${long}.md`,
      'Meeting  notes.md',
    ])
  })
  test('whose names a disk on Windows could not hold keep them, and a canvas card still shows them', async () => {
    const board = '{\n  "nodes": [{ "id": "a", "type": "file", "file": "Questions/Why?.md" }],\n  "edges": []\n}'
    const plan = await vault(file('Questions/Why?.md', '# Why'), file('Questions/Board.canvas', board))
    const canvas = plan.files.find((one) => one.path === 'Questions/Board.canvas')
    expect(plan.files.map((one) => one.path)).toContain('Questions/Why?.md')
    expect(canvas?.kind === 'file' && new TextDecoder().decode(await canvas.bytes())).toBe(board)
  })
  test('that Orden wrote out for a disk come back under the names they had (#2615)', async () => {
    const plan = await vault(
      file('Home.md', 'See [[What? Now]].\n'),
      file('Q1： costs/What？ Now.md', 'asked'),
      file('ＣON.md', 'device'),
    )
    expect(plan.files.map((one) => one.path)).toEqual(expect.arrayContaining(['Q1: costs/What? Now.md', 'CON.md']))
    expect(textIn(plan, 'Home.md')).toBe('See [[What? Now]].\n')
  })
  test('keep both names when one holds a star', async () => {
    const plan = await vault(
      file('Why*.png', 'star picture'),
      file('Why.png', 'plain picture'),
      file('Note.md', '![[Why.png]] and ![[Why*.png]]\n'),
    )
    const bytesAt = async (path: string) => {
      const found = plan.files.find((one) => one.path === path)
      return found?.kind === 'file' ? new TextDecoder().decode(await found.bytes()) : null
    }
    expect(await bytesAt('Why.png')).toBe('plain picture')
    expect(await bytesAt('Why*.png')).toBe('star picture')
    const note = plan.files.find((one) => one.path === 'Note.md')
    expect(note?.kind === 'note' && note.text).toBe('![[Why.png]] and ![[Why*.png]]\n')
  })
  test('arrive both when one is named with a space in front to sort first', async () => {
    const plan = await vault(
      file('Home.md', 'See [[Inbox]].\n'),
      file(' Inbox.md', 'pinned inbox'),
      file('Inbox.md', 'the other inbox'),
    )
    const notes = plan.files.flatMap((one) => (one.kind === 'note' ? [[one.path, one.text]] : []))
    expect(notes).toEqual([
      ['Home.md', 'See [[Inbox]].\n'],
      ['Inbox 2.md', 'pinned inbox\n'],
      ['Inbox.md', 'the other inbox\n'],
    ])
  })
  test('arrive both when their names differ only in how an accent is composed', async () => {
    const plan = await vault(file('Caf\u00e9.md', 'typed on Linux'), file('Cafe\u0301.md', 'synced from a Mac'))
    const notes = plan.files.flatMap((one) => (one.kind === 'note' ? [one.path] : []))
    expect(notes).toEqual(['Caf\u00e9.md', 'Cafe\u0301 2.md'])
  })
  test('keep a saved web page as the page, not a note made of it', async () => {
    const page = '<html><body><p style="color:red">Hi</p></body></html>'
    const plan = await vault(file('Clips/Article.html', page), file('Clips/Article.md', '# Notes on [[Article.html]]'))
    const kept = plan.files.find((one) => one.path === 'Clips/Article.html')
    expect(kept?.kind).toBe('file')
    expect(kept?.kind === 'file' && new TextDecoder().decode(await kept.bytes())).toBe(page)
    expect(plan.files.map((one) => one.path).sort()).toEqual(['Clips/Article.html', 'Clips/Article.md'])
    expect(plan.lost).toEqual([])
  })
  test('land at the top of the space from a zip whose one entry is the vault', async () => {
    const sources = await brainZip(
      await zipped({
        'Brain/.obsidian/app.json': '{}',
        'Brain/Home.md': '# Home\n\nSee [[Projects/Plan]]',
        'Brain/Projects/Plan.md': '# Plan',
        'Brain/Map.canvas': '{"nodes":[{"type":"file","file":"Projects/Plan.md"}]}',
      }),
    )
    await expect(detect(sources)).resolves.toBe('obsidian')
    await expect(pathsFrom(sources)).resolves.toEqual(['Home.md', 'Map.canvas', 'Projects/Plan.md'])
  })
  test('keep their accented names from a zip Windows made', async () => {
    const ascii = (said: string) => [...new TextEncoder().encode(said)]
    const cafe = (before: string, after: string) => new Uint8Array([...ascii(`${before}Caf`), 0x82, ...ascii(after)])
    const zip = windowsZip([
      [new Uint8Array(ascii('Brain/.obsidian/app.json')), '{}'],
      [new Uint8Array(ascii('Brain/Home.md')), 'See [[Café]] and ![[Café.png]]\n'],
      [cafe('Brain/', '.md'), '# Café\n'],
      [cafe('Brain/Attachments/', '.png'), 'png'],
      [new Uint8Array(ascii('Brain/Crème.md')), '# Crème\n'],
    ])
    const sources = await brainZip(zip)
    await expect(detect(sources)).resolves.toBe('obsidian')
    await expect(pathsFrom(sources)).resolves.toEqual(['Attachments/Café.png', 'Café.md', 'Crème.md', 'Home.md'])
  })
  test('keep their Japanese names from a zip a Japanese Windows made', async () => {
    const ascii = (said: string) => [...new TextEncoder().encode(said)]
    const memo = [0x83, 0x81, 0x83, 0x82]
    const zip = windowsZip([
      [new Uint8Array(ascii('Brain/.obsidian/app.json')), '{}'],
      [new Uint8Array(ascii('Brain/Home.md')), 'See [[メモ]]\n'],
      [new Uint8Array([...ascii('Brain/'), ...memo, ...ascii('.md')]), '# メモ\n'],
    ])
    vi.stubGlobal('navigator', { language: 'ja-JP' })
    try {
      const sources = await brainZip(zip)
      await expect(pathsFrom(sources)).resolves.toEqual(['Home.md', 'メモ.md'])
    } finally {
      vi.unstubAllGlobals()
    }
  })
  test('land at the top of the space with their app.json when a hidden file sits beside the vault', async () => {
    const sources = [
      file('Brain/.obsidian/app.json', '{"useMarkdownLinks":true}'),
      file('Brain/Home.md', 'hi'),
      file('.nomedia', ''),
    ]
    await expect(detect(sources)).resolves.toBe('obsidian')
    await expect(pathsFrom(sources)).resolves.toEqual(['Home.md'])
    await expect(obsidianLinks(sources)).resolves.toBe('shortest')
  })
  test('stay in their folders when the folder picked holds more than one vault', async () => {
    const notes = async (sources: Source[]) => pathsFrom(sources)
    await expect(
      notes([
        file('Work/.obsidian/app.json', '{"useMarkdownLinks": true}'),
        file('Work/Home.md', '# Work home'),
        file('Personal/.obsidian/app.json', '{}'),
        file('Personal/Home.md', '# Personal home'),
      ]),
    ).resolves.toEqual(['Personal/Home.md', 'Work/Home.md'])
    await expect(
      notes([
        file('Home.md', '# Loose home'),
        file('Vault/.obsidian/app.json', '{}'),
        file('Vault/Home.md', '# Vault home'),
      ]),
    ).resolves.toEqual(['Home.md', 'Vault/Home.md'])
  })
  test('keep a note’s line endings and the blank lines above a rule', async () => {
    const windows = '# T\r\n\r\nline\r\n'
    const rule = '\n---\nnot: properties\n---\n'
    await expect(noteFrom('A.md', file('A.md', windows))).resolves.toBe(windows)
    await expect(noteFrom('A.md', file('A.md', '# T\r\n\r\nline'))).resolves.toBe(windows)
    await expect(noteFrom('A.md', file('A.md', rule))).resolves.toBe(rule)
  })
  test('keep a note that opens with an indented code block as code', async () => {
    const code = '    let x = 1\n    let y = 2\n\nAfter.\n'
    await expect(noteFrom('Code.md', file('Code.md', code))).resolves.toBe(code)
  })
})
