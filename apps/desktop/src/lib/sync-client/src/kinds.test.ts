import { describe, expect, test } from 'vitest'
import { writeShortcut } from '@orden/scan/shortcut'
import { TEXT } from '@orden/rooms'
import { seedUpdate } from '@orden/sync-core'
import * as Y from 'yjs'
import { Doc, HERE, MINE } from './docs'
import { fileOf, joinsAs, judge, Said, turn } from './kinds'

describe('a web page changed on two devices', () => {
  const when = new Date('2026-10-01T10:00:00Z')
  const base = writeShortcut('https://docs.example.com/a', 'Docs', when, 'https://docs.example.com/')
  const here = writeShortcut('https://docs.example.com/b', 'Docs B', when, 'https://docs.example.com/')
  const there = writeShortcut('https://docs.example.com/c', 'Docs C', when, 'https://docs.example.com/')
  test('the newer copy stands and nothing is lost to a version', () => {
    const newerThere = judge('link', base, here, there, { local: 1, remote: 2 })
    expect(newerThere.verdict).toBe('minor')
    expect(newerThere.resolution).toContain('docs.example.com/c')
    expect(newerThere.lost).toEqual({ local: false, remote: false })
    const newerHere = judge('link', base, here, there, { local: 3, remote: 2 })
    expect(newerHere.resolution).toContain('docs.example.com/b')
  })
  test('one side unchanged is the other side, asked nothing', () => {
    expect(judge('link', base, base, there, { local: 1, remote: 2 })).toMatchObject({
      verdict: 'clean',
      resolution: there,
    })
  })
})
describe('a note seeded with Windows line ends', () => {
  function seeded(words: string): Y.Doc {
    const doc = new Y.Doc()
    doc.getText(TEXT).insert(0, words)
    return doc
  }
  test('takes another program’s edit, rather than refusing every one after', () => {
    const held = '# Plan\r\n\r\nline one\r\n'
    const doc = seeded(held)
    turn('words', doc, held, '# Plan\r\n\r\nline one\r\n\r\nadded offline\r\n', MINE)
    expect(doc.getText(TEXT).toJSON()).toBe('# Plan\n\nline one\n\nadded offline\n')
  })
  test('and an edit worked out against its words with Unix line ends', () => {
    const doc = seeded('# Plan\r\n\r\nline one\r\n')
    turn('words', doc, '# Plan\n\nline one\n', '# Plan\n\nline one\nline two\n', MINE)
    expect(doc.getText(TEXT).toJSON()).toBe('# Plan\n\nline one\nline two\n')
  })
})
describe('an edit worked out against words the document no longer holds (lxorb/orden-issues#2446)', () => {
  test('takes away only what it saw, and leaves the words that came since', () => {
    const doc = new Y.Doc()
    doc.getText(TEXT).insert(0, 'New first.\n\nThe cat sat.\n\nOutro!\n')
    turn('words', doc, 'The cat sat.\n\nOutro.\n', 'The dog sat.\n\n', MINE)
    expect(doc.getText(TEXT).toJSON()).toContain('New first.\n\nThe dog sat.\n')
    expect(doc.getText(TEXT).toJSON()).toContain('!')
  })
  const card = (id: string, text: string, x = 0) => ({ id, type: 'text', text, x, y: 0, width: 100, height: 50 })
  const board = (...nodes: unknown[]) => JSON.stringify({ nodes, edges: [] })
  test.each([
    ['a card both sides have made', [], 'shared words', 'shared words and later'],
    ['a card both sides wrote over', [card('a', 'one')], 'mine is another sentence', 'one, grown by a long tail'],
  ])('on a canvas keeps both words of %s', (_, was, mine, since) => {
    const doc = new Y.Doc()
    turn('plane', doc, board(), board(card('a', since)), MINE)
    turn('plane', doc, board(...was), board(card('a', mine)), MINE)
    const { nodes } = JSON.parse(fileOf('plane', doc)) as { nodes: { text: string }[] }
    expect(nodes).toHaveLength(1)
    expect(nodes[0]?.text).toContain(mine)
    expect(nodes[0]?.text).toContain(since.slice(since.lastIndexOf(' ')))
  })
  test('on a link leaves the one address it was turned to', () => {
    const doc = new Y.Doc()
    doc.getText(TEXT).insert(0, 'https://b.example/since')
    turn('link', doc, 'https://a.example/', 'https://c.example/mine', MINE)
    expect(doc.getText(TEXT).toJSON()).toBe('https://c.example/mine')
  })
  test('on a canvas keeps a card written, made or moved since', () => {
    const doc = new Y.Doc()
    turn(
      'plane',
      doc,
      board(),
      board(card('a', 'one more'), card('b', 'two!'), card('c', 'three', 9), card('d', 'new')),
      MINE,
    )
    const was = board(card('a', 'one'), card('b', 'two'), card('c', 'three'), card('e', 'gone'))
    turn('plane', doc, was, board(card('a', 'my one'), card('c', 'tree')), MINE)
    const { nodes } = JSON.parse(fileOf('plane', doc)) as { nodes: { id: string; text: string; x: number }[] }
    expect(nodes.map(({ id, text, x }) => [id, text, x]).sort()).toEqual([
      ['a', 'my one more', 0],
      ['b', 'two!', 0],
      ['c', 'tree', 9],
      ['d', 'new', 0],
    ])
  })
})
test('a passage kept against a deletion is known as kept until the words that keep it have landed', () => {
  const PASSAGE = 'the ferry leaves from the northern pier\n'
  const theirs = new Y.Doc()
  theirs.getText(TEXT).insert(0, PASSAGE)
  const seed = Y.encodeStateAsUpdateV2(theirs)
  theirs.getText(TEXT).delete(0, PASSAGE.length)
  const [now, changed] = [() => 1, () => undefined]
  const doc = Doc.fresh('n', 'words', 1, 7, now, changed, seed, 1)
  const write = (words: string) => {
    doc.write((live) => turn('words', live, doc.text(), words, HERE))
    doc.flush()
  }
  write(`${PASSAGE}lima\n`)
  doc.outgoing(() => 'p1')
  doc.took(Y.encodeStateAsUpdateV2(theirs), 2)
  write(`${PASSAGE}lima\n`)
  doc.joined(PASSAGE)
  doc.confirmFlight(3)
  expect(doc.baseAgainst(`${PASSAGE}romeo\n`)).toContain(PASSAGE.trim())
  doc.outgoing(() => 'p2')
  doc.confirmFlight(4)
  expect(doc.numbers().root).toBeUndefined()
})
describe('an open tab joining its document', () => {
  test('joins where the tab and the entry agree', () => {
    expect(joinsAs('note', 'note')).toBe('views')
    expect(joinsAs('canvas', 'canvas')).toBe('surface')
    expect(joinsAs('pages', 'pages')).toBe('surface')
    expect(joinsAs('canvas', 'pages')).toBe('surface')
  })
  test('joins neither way where a rename made the two disagree', () => {
    expect(joinsAs('canvas', 'note')).toBeNull()
    expect(joinsAs('note', 'canvas')).toBeNull()
  })
})
describe('what a plane reads', () => {
  test('is a canvas, and not any JSON object', () => {
    expect(new Said('{"nodes":[],"edges":[]}').readable('plane')).toBe(true)
    expect(new Said('{"nodes":[]}').readable('plane')).toBe(true)
    expect(new Said('{"title":"x"}').readable('plane')).toBe(false)
    expect(new Said('{"nodes":{}}').readable('plane')).toBe(false)
    expect(new Said('prose').readable('plane')).toBe(false)
    expect(new Said('').readable('plane')).toBe(false)
    expect(new Said('{"title":"x"}').readable('words')).toBe(true)
  })
})
test('a document knows whether its file lacks only words typed here, however the words of others came (lxorb/orden-issues#2499)', () => {
  const now = () => 1
  const changed = () => undefined
  const whole = (text: string) => seedUpdate('n', 2, text)
  const comes: Record<string, (doc: Doc) => void> = {
    room: (doc) => Y.applyUpdateV2(doc.open(), whole('two'), 'room'),
    'pull while it is open': (doc) => {
      doc.open()
      doc.took(whole('two'), 2)
    },
    'pull while it is closed': (doc) => doc.took(whole('two'), 2),
    'new epoch': (doc) => doc.restart(whole('two'), 2, 2, 8),
  }
  for (const [how, come] of Object.entries(comes)) {
    const doc = Doc.fresh('n', 'words', 1, 7, now, changed, seedUpdate('n', 1, 'one'), 1)
    const types = () => doc.write((live) => turn('words', live, doc.text(), `${doc.text()} and`, MINE))
    const typedOnly = () => {
      const again = Doc.fromRow(doc.row(), doc.numbers(), 'words', now, changed)
      expect(again.numbers().typed, how).toBe(doc.numbers().typed)
      return doc.numbers().typed === true
    }
    types()
    const before = doc.text()
    doc.saving(before)
    expect(typedOnly(), how).toBe(true)
    come(doc)
    doc.saving(before)
    types()
    doc.filed(before)
    expect(typedOnly(), how).toBe(false)
    doc.saving(doc.text())
    const saved = doc.text()
    types()
    doc.filed(saved)
    expect(typedOnly(), how).toBe(true)
    come(doc)
    doc.filed(doc.text())
    types()
    expect(typedOnly(), how).toBe(true)
  }
})
test('what an open document says is as new as the document, also for whoever hears of a change', () => {
  const doc = Doc.fresh(
    'n',
    'words',
    1,
    7,
    () => 1,
    () => undefined,
    seedUpdate('n', 1, 'one'),
    1,
  )
  const heard: string[] = []
  const words = doc.open().getText(TEXT)
  words.observe(() => heard.push(doc.text()))
  const there = new Y.Doc()
  Y.applyUpdateV2(there, doc.whole())
  there.getText(TEXT).insert(0, 'theirs ')
  const said = [doc.text()]
  doc.write((live) =>
    live.transact(() => {
      words.insert(3, ' t')
      said.push(doc.text())
      words.insert(5, 'wo')
    }, HERE),
  )
  said.push(doc.text())
  doc.took(Y.encodeStateAsUpdateV2(there), 2)
  said.push(doc.text())
  doc.restart(seedUpdate('n', 2, 'anew'), 3, 2, 8)
  said.push(doc.text())
  doc.close()
  said.push(doc.text())
  expect(said).toEqual(['one', 'one t', 'one two', 'theirs one two', 'anew', 'anew'])
  expect(heard).toEqual(['one two', 'theirs one two'])
})
