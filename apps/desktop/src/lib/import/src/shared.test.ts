import { renderMarkdown } from '@orden/markdown'
import { readTask } from '@orden/markdown/task-line'
import { heldEscapes, released } from '@orden/markdown/escapes'
import type { Arrived, SharedItem } from '@orden/contracts'
import { describe, expect, test } from 'vitest'
import {
  arrivedFrom,
  embedFor,
  isNote,
  isPicture,
  readShared,
  sharedPlan,
  sharedTask,
  sharedTitle,
  sharedMarkdown,
  sharedWords,
} from './shared'

const item = (one: Partial<SharedItem>): SharedItem => ({
  name: '',
  mime: '',
  size: 0,
  text: null,
  ...one,
})
const arrived = (one: Partial<Arrived>): Arrived => ({
  action: 'android.intent.action.SEND',
  subject: '',
  items: [],
  ...one,
})
const bytes = (text: string) => new TextEncoder().encode(text)
describe('what the activity said', () => {
  test('a share of words', () => {
    const read = arrivedFrom(
      JSON.stringify({
        action: 'android.intent.action.SEND',
        subject: 'The plan',
        items: [{ name: '', mime: 'text/plain', size: 0, text: 'Two lines\nabout it' }],
      }),
    )
    expect(read?.subject).toBe('The plan')
    expect(read?.items).toEqual([{ name: '', mime: 'text/plain', size: 0, text: 'Two lines\nabout it' }])
  })
  test('a share of a picture, which is bytes to ask for', () => {
    const read = arrivedFrom(
      JSON.stringify({
        action: '',
        subject: '',
        items: [{ name: 'a.png', mime: 'image/png', size: 12 }],
      }),
    )
    expect(read?.items).toEqual([{ name: 'a.png', mime: 'image/png', size: 12, text: null }])
  })
  test('nothing at all, in every shape nothing arrives in', () => {
    expect(arrivedFrom('')).toBe(null)
    expect(arrivedFrom('undefined')).toBe(null)
    expect(arrivedFrom('null')).toBe(null)
    expect(arrivedFrom('[]')).toBe(null)
    expect(arrivedFrom('{"items":[]}')).toBe(null)
    expect(arrivedFrom('{"items":[{"name":"a.png","size":0}]}')).toBe(null)
  })
  test('an item whose fields are not what they say', () => {
    const read = arrivedFrom('{"action":7,"subject":{},"items":[{"name":null,"mime":1,"size":"12","text":"x"},"no"]}')
    expect(read).toEqual({
      action: '',
      subject: '',
      items: [{ name: '', mime: '', size: 0, text: 'x' }],
    })
  })
})
describe('what each thing is', () => {
  test('a picture by its type, or by its name where there is no type', () => {
    expect(isPicture(item({ mime: 'image/jpeg' }))).toBe(true)
    expect(isPicture(item({ name: 'holiday.JPG', mime: 'application/octet-stream' }))).toBe(true)
    expect(isPicture(item({ name: 'report.pdf', mime: 'application/pdf' }))).toBe(false)
    expect(isPicture(item({ name: 'a.png', text: 'not really' }))).toBe(false)
  })
  test('a note is markdown, or plain text, which is a note nobody called one', () => {
    expect(isNote(item({ name: 'Plan.md', mime: 'text/markdown' }))).toBe(true)
    expect(isNote(item({ name: 'Plan.markdown', mime: 'application/octet-stream' }))).toBe(true)
    expect(isNote(item({ name: 'notes.txt', mime: 'text/plain' }))).toBe(true)
    expect(isNote(item({ name: 'a.png', mime: 'image/png' }))).toBe(false)
  })
})
describe('what the note is called', () => {
  test('a shared link whose site is punycode is titled as itself', async () => {
    const json = JSON.stringify({
      subject: '',
      items: [{ name: '', mime: 'text/plain', text: 'https://xn--mnchen-3ya.de/a' }],
    })
    expect((await readShared(json))?.title).toBe('münchen.de')
  })
  test('the subject, which is the title of the page a link came from', () => {
    expect(sharedTitle(arrived({ subject: 'Costs: Q1/Q2', items: [item({ text: 'https://x.test/a' })] }))).toBe(
      'Costs: Q1 Q2',
    )
  })
  test('the first line of the words, when there is no subject', () => {
    expect(sharedTitle(arrived({ items: [item({ text: '# The plan\n\nand the rest' })] }))).toBe('The plan')
  })
  test('the host, for a link and nothing else', () => {
    expect(sharedTitle(arrived({ items: [item({ text: 'https://www.example.test/a/b?c' })] }))).toBe('example.test')
  })
  test('the file, for a share with no words in it', () => {
    expect(sharedTitle(arrived({ items: [item({ name: 'holiday.png', mime: 'image/png', size: 4 })] }))).toBe('holiday')
  })
})
describe('a share as a task', () => {
  test('its title, linked to where it came from', () => {
    expect(
      sharedTask(arrived({ subject: 'Read: the plan [draft]', items: [item({ text: 'https://x.test/a' })] })),
    ).toBe('[Read: the plan draft](https://x.test/a)')
  })
  test('its first line, where it came from nowhere', () => {
    expect(sharedTask(arrived({ items: [item({ text: 'Call the plumber\nabout the sink' })] }))).toBe(
      'Call the plumber',
    )
  })
  test('its words are words, in the link and out of it', () => {
    expect(sharedTask(arrived({ items: [item({ text: 'Prices $5-$10 ~5 min' })] }))).toBe('Prices \\$5-\\$10 \\~5 min')
    expect(sharedTask(arrived({ subject: 'Cost $5-$10', items: [item({ text: 'https://x.test/a' })] }))).toBe(
      '[Cost \\$5-\\$10](https://x.test/a)',
    )
    const line = `- [ ] ${sharedTask(arrived({ items: [item({ text: 'Prices $5-$10 ~5 min' })] }))}`
    expect(renderMarkdown(line)).toContain('Prices $5-$10 ~5 min</li>')
  })
  test('no word of it is read as a field of the task', () => {
    for (const said of ['Read later #tips', 'Concert 📅 2026-11-01 ⏫', 'Pay rent 🔁 every month', 'Plan it ^abc']) {
      const task = readTask(`- [ ] ${sharedTask(arrived({ items: [item({ text: said })] }))}`)
      expect(task?.tags).toEqual([])
      expect(task?.due).toBeUndefined()
      expect(task?.priority).toBe(4)
      expect(task?.recurrence).toBeUndefined()
      expect(task?.fields).toEqual({})
      expect(released(heldEscapes(task?.text ?? '')).replace(/\u2060/g, '')).toBe(said)
    }
    const line = `- [ ] ${sharedTask(arrived({ items: [item({ text: 'Read later #tips' })] }))}`
    expect(renderMarkdown(line, { tagHref: (tag) => `#${tag}` })).toContain('Read later #tips</li>')
  })
  test('a tag in what was shared is not a tag in the task', () => {
    const task = sharedTask(arrived({ items: [item({ text: '<img src=https://t.example/p.gif> https://x.test/a' })] }))
    expect(task).not.toMatch(/(?<!\\)<(?=[A-Za-z/])/)
  })
})
describe('the markdown for one thing', () => {
  test('a picture is drawn and a file is linked', () => {
    expect(embedFor(item({ name: 'a b.png', mime: 'image/png' }), 'assets/a b.png')).toBe('![](assets/a%20b.png)')
    expect(embedFor(item({ name: 'a#b?.png', mime: 'image/png' }), '50%/a#b?.png')).toBe('![](50%25/a%23b%3F.png)')
    expect(embedFor(item({ name: 'report.pdf', mime: 'application/pdf' }), 'assets/report.pdf')).toBe(
      '[report.pdf](assets/report.pdf)',
    )
  })
  test("a file's name is words, its tags and brackets as well", () => {
    const linked = embedFor(item({ name: '<img src=x>[1].zip' }), 'assets/a.zip')
    expect(linked).toBe('[\\<img src=x>\\[1\\].zip](assets/a.zip)')
    expect(renderMarkdown(linked)).toBe('<p><a href="assets/a.zip">&lt;img src=x&gt;[1].zip</a></p>\n')
  })
})
describe('what a share becomes', () => {
  type Carried = Partial<SharedItem> & { body?: string | Uint8Array; at?: string }
  const planned = (items: Carried[], subject = '', folder = '', title = '') =>
    sharedPlan(
      arrived({
        subject,
        items: items.map(({ body, at: _at, ...one }) => item({ size: body?.length ?? 0, ...one })),
      }),
      new Map(items.flatMap(({ body }, at) => (body ? [[at, typeof body === 'string' ? bytes(body) : body]] : []))),
      new Date('2026-09-12T10:00:00Z'),
      new Map(items.flatMap(({ at: stored }, at) => (stored ? [[at, stored]] : []))),
      folder,
      title,
    )
  const paths = (plan: ReturnType<typeof planned>) => plan.files.map((one) => one.path)
  const words = (plan: ReturnType<typeof planned>) => plan.files.map((one) => (one.kind === 'note' ? one.text : null))
  const PDF: Carried = { name: 'Lecture 4.pdf', mime: 'application/pdf', body: '%PDF' }
  const HUT: Carried = { name: 'hut.png', mime: 'image/png', body: 'png' }
  const markdown = (name: string, body: string): Carried => ({ name, mime: 'text/markdown', body })
  test('shared words are words, and a tag in them opens no markup', () => {
    const [text] = words(
      planned([{ text: 'Fine <img src=https://t.example/p.gif><style>body{display:none}</style>' }], 'A page'),
    )
    expect(text).toContain('Fine \\<img src=https://t.example/p.gif>\\<style>')
    expect(text).not.toMatch(/(?<!\\)<(?=[A-Za-z/])/)
  })
  test('a link, with where it came from and when', () => {
    expect(planned([{ text: 'Read this: https://x.test/a' }], 'A page').files).toEqual([
      {
        kind: 'note',
        path: 'A page.md',
        text: '---\ndate: 2026-09-12\nsource: https://x.test/a\n---\n\n# A page\n\nRead this: https://x.test/a\n',
      },
    ])
  })
  test('shared words read back as themselves, and shared markdown stays markdown', () => {
    const plan = planned(
      [
        { mime: 'text/plain', text: 'Tickets $5-$10, format is %%d\nrest' },
        { mime: 'text/markdown', text: 'Some **bold** and $x^2$' },
      ],
      'Prices',
    )
    expect(words(plan)[0]).toContain('Tickets \\$5-\\$10, format is %\\%d\nrest\n\nSome **bold** and $x^2$')
    expect(sharedMarkdown(arrived({ items: [item({ text: 'wait ~5 or ~10' })] }))).toBe('wait \\~5 or \\~10')
  })
  test('a picture is drawn in the note from where it was stored, and the plan writes no file for it', () => {
    const plan = planned([{ ...HUT, at: 'https://orden.so/i/ab12.png' }])
    expect(paths(plan)).toEqual(['hut.md'])
    expect(words(plan)[0]).toContain('![](https://orden.so/i/ab12.png)')
  })
  test('into a folder chosen in the space, under a title typed over the one found', () => {
    const plan = planned(
      [{ text: 'Two huts' }, { ...HUT, at: '../../assets/hut.png' }],
      'Found title',
      'Trips/Alps/',
      '  Huts to try  ',
    )
    expect(paths(plan)).toEqual(['Trips/Alps/Huts to try.md'])
    expect(words(plan)[0]).toContain('# Huts to try')
    expect(words(plan)[0]).toContain('![](../../assets/hut.png)')
    expect(paths(planned([{ text: 'x' }], 'Found', '', ' '))).toEqual(['Found.md'])
  })
  test('a shared note file and a paper go into the chosen folder, under the title typed', () => {
    const plan = markdown('plan.md', '# Plan')
    expect(paths(planned([plan], '', 'Work'))).toEqual(['Work/plan.md'])
    expect(paths(planned([PDF], '', 'Work'))).toEqual(['Work/Lecture 4.pdf'])
    expect(paths(planned([PDF], '', '', 'Typed over'))).toEqual(['Typed over.pdf'])
    expect(paths(planned([plan], '', '', 'Typed over'))).toEqual(['Typed over.md'])
  })
  test('a PDF on its own is its notebook, as one imported is (#400)', async () => {
    const plan = planned([PDF])
    expect(plan.format).toBe('pdf-pages')
    const [paper] = plan.files
    expect(paper).toMatchObject({ kind: 'file', path: 'Lecture 4.pdf', pages: true })
    expect(paper?.kind === 'file' && (await paper.bytes())).toEqual(bytes('%PDF'))
  })
  test('a file is its own note, with the words it holds, whatever encoding they are in', () => {
    const plan = planned([
      markdown('Kit list.md', '# Kit\n\nA tent'),
      { name: 'Café.txt', mime: 'text/plain', body: Uint8Array.from([0x43, 0x61, 0x66, 0xe9]) },
      { name: 'Wide.txt', mime: 'text/plain', body: Uint8Array.from([0xff, 0xfe, 0x57, 0x00, 0xe9, 0x00]) },
    ])
    expect(paths(plan)[0]).toBe('Kit list.md')
    expect(words(plan)).toEqual(['# Kit\n\nA tent', 'Café', 'Wé'])
  })
  test('words and pictures and a file, a PDF as well, in one note', () => {
    const plan = planned(
      [{ text: 'What we need' }, { ...HUT, at: 'assets/hut.png' }, { ...PDF, at: 'assets/route.pdf' }],
      'Trip',
    )
    expect(paths(plan)).toEqual(['Trip.md'])
    const [text] = words(plan)
    expect(text).toContain('What we need')
    expect(text).toContain('![](assets/hut.png)')
    expect(text).toContain('[Lecture 4.pdf](assets/route.pdf)')
    expect(text).not.toContain('source:')
  })
  test('two notes of one name, in any case, are two notes', () => {
    expect(paths(planned([markdown('Kit.md', 'one'), markdown('kit.md', 'two')], 'Trip'))).toEqual([
      'Kit.md',
      'kit 2.md',
    ])
  })
  test('a file nothing carried bytes for is left out entirely', () => {
    expect(planned([{ name: 'gone.png', mime: 'image/png', size: 40 }]).files).toEqual([])
  })
  test('the words that came over, however many items carried them', () => {
    expect(sharedWords(arrived({ items: [item({ text: 'one' }), item({ text: 'two' })] }))).toBe('one\n\ntwo')
  })
})
