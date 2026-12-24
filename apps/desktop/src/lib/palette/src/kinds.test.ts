import { describe, expect, test } from 'vitest'
import { candidates, headingCandidates, resting } from './kinds'
import { MOST_PLACES, ranked } from '../../matching/src/api'
import { command, file, named, NOW, ROOT, setting, tab, visit, world } from './world.fixture'

const FILES = [
  file('Plan.md'),
  file('Uni/Lecture 3.md'),
  file('Uni/Plan.md'),
  file('Home/Tax.md'),
  file('Print shop.md'),
  file('Board.canvas'),
  file('Paper.pdf'),
  file('Moodle.url'),
]
const COMMANDS = [
  command('print', 'Print'),
  command('new', 'New note', { hint: 'Ctrl+N' }),
  command('reopen', 'Reopen closed tab'),
  command('reading', 'Reading'),
  command('web-find', 'Find in page'),
  command('split-right', 'Split right', { disabled: true }),
]
const SETTINGS = [
  setting('Text size', 'Editor', { names: ['font', 'zoom'] }),
  setting('Check spelling', 'Editor', { names: ['spellcheck'] }),
  setting('Mode', 'Appearance', { section: 'appearance', names: ['Dark', 'Light', 'theme'] }),
]
const everything = (more: Parameters<typeof world>[0] = {}) =>
  candidates(world({ files: FILES, commands: COMMANDS, settings: SETTINGS, ...more }))
const top = (term: string, more: Parameters<typeof world>[0] = {}, count = 3) =>
  ranked(term, everything(more)).slice(0, count).map(named)
describe('one list of everything', () => {
  test('finds notes, commands, pages and settings from one field', () => {
    const found = ranked('print', everything()).map(named)
    expect(found).toContain('Print shop')
    expect(found).toContain('> Print')
    expect(top('spelling', {}, 1)).toEqual(['setting Check spelling'])
    expect(top('moodle', { pages: [visit('https://moodle-app2.let.ethz.ch/', 'Moodle ETH')] })).toContain(
      'page Moodle ETH',
    )
  })
  test('puts a note before a command that matches as well, for a letter or two', () => {
    expect(top('p', {}, 2)).toEqual(['Plan', 'Plan'])
    expect(top('pr', {}, 1)).toEqual(['Print shop'])
  })
  test('lets the exact name of a command win', () => {
    expect(top('print', {}, 1)).toEqual(['> Print'])
    expect(top('reading', {}, 1)).toEqual(['> Reading'])
  })
  test('holds a setting back unless the words are its own', () => {
    expect(ranked('tax', everything()).map(named)).not.toContain('setting Text size')
    expect(top('text size', {}, 1)).toEqual(['setting Text size'])
    expect(ranked('font', everything()).map(named)).toContain('setting Text size')
  })
  test('finds a name whichever quotes and dashes it was written with', () => {
    const written = { files: [file('Bob’s trip.md'), file('Mon – Fri.md')] }
    expect(top("bob's", written)).toEqual(['Bob’s trip'])
    expect(top('mon -', written)).toEqual(['Mon – Fri'])
  })
  test('finds words in any order', () => {
    expect(top('spelling check', {}, 1)).toEqual(['setting Check spelling'])
    expect(top('tab closed', {}, 1)).toEqual(['> Reopen closed tab'])
  })
  test('forgives one slip in a longer word, when little else was found', () => {
    expect(top('reopne', {}, 1)).toEqual(['> Reopen closed tab'])
    expect(ranked('pln', everything()).map(named)).toContain('Plan')
  })
  test('sinks a command that cannot run now, and lifts one about the tab in front', () => {
    const split = ranked('split', everything())
    expect(split.map(named)).toEqual(['> Split right'])
    const find = (focused: 'web' | 'note') =>
      ranked('find', everything({ focused, files: [...FILES, file('Findings.md')] })).map(named)
    expect(find('note')[0]).toBe('Findings')
    expect(find('web')[0]).toBe('> Find in page')
  })
  test('lets use carry a thing up, but not past a better match', () => {
    const used = (key: string) => (key === 'setting:editor/Text size' ? 12 : 0)
    expect(top('te', { worth: used }, 1)).toEqual(['setting Text size'])
    expect(top('tax', { worth: used }, 1)).toEqual(['Tax'])
  })
})
describe('one row per place', () => {
  test('a note that is open is its tab, switched to', () => {
    const open = tab('t1', 'Tax', { path: `${ROOT}/Home/Tax.md` })
    const found = ranked('tax', everything({ tabs: [open] })).map(named)
    expect(found).toEqual(['tab Tax'])
  })
  test('a page that is open is its tab', () => {
    const url = 'https://moodle-app2.let.ethz.ch/'
    const found = ranked(
      'moodle',
      everything({
        tabs: [tab('w', 'Moodle ETH', { kind: 'web', url })],
        pages: [visit(url, 'Moodle ETH')],
      }),
    ).map(named)
    expect(found.filter((one) => one.includes('Moodle ETH'))).toEqual(['tab Moodle ETH'])
  })
  test('the tab in front is found, but not first', () => {
    const here = tab('t1', 'Plan', { path: `${ROOT}/Plan.md` })
    expect(top('plan', { tabs: [here], active: 't1' }, 2)).toEqual(['Plan', 'tab Plan'])
  })
  test('a bookmarked note is the note, raised; a heading is a row of its own', () => {
    const found = ranked(
      'plan',
      everything({
        bookmarks: [
          { kind: 'note', path: 'Uni/Plan.md', text: '' },
          { kind: 'heading', path: 'Plan.md', text: 'Plan B' },
        ],
      }),
    )
    const [first] = found
    expect(first?.path).toBe(`${ROOT}/Uni/Plan.md`)
    expect(found.map(named)).toContain('bookmark Plan B')
  })
  test('a bookmarked heading reads as its words, and still opens at the heading as written (#2443)', () => {
    const mark = { kind: 'heading' as const, path: 'Plan.md', text: 'Plan [B](https://example.com/b)' }
    const [row] = ranked('plan b', everything({ bookmarks: [mark] })).filter((one) => one.kind === 'bookmark')
    expect(row?.kind === 'bookmark' && [row.label, row.mark.text]).toEqual(['Plan B', mark.text])
  })
  test('a setting a command already opens is the command', () => {
    const found = candidates(
      world({
        commands: [command('shortcuts', 'Shortcuts')],
        settings: [setting('Shortcuts', 'Settings')],
      }),
    )
    expect(found.map((one) => named(one.item))).toEqual(['> Shortcuts'])
  })
})
describe('a field with nothing typed', () => {
  test('lists what was used lately, notes and commands together, newest first', () => {
    const at: Record<string, number> = {
      'command:reopen': NOW - 1000,
      [`note:${ROOT}/Home/Tax.md`]: NOW - 2000,
      'command:print': NOW - 3000,
    }
    const all = everything({ recent: [`${ROOT}/Home/Tax.md`, `${ROOT}/Plan.md`] })
    const rows = resting(
      all,
      { recent: [`${ROOT}/Home/Tax.md`, `${ROOT}/Plan.md`], active: null },
      (key) => at[key] ?? null,
      6,
    )
    expect(rows.map(named)).toEqual(['> Reopen closed tab', 'Tax', '> Print', 'Plan', 'Lecture 3', 'Plan'])
  })
  test('leaves out the tab in front', () => {
    const here = tab('t1', 'Tax', { path: `${ROOT}/Home/Tax.md` })
    const recent = [`${ROOT}/Home/Tax.md`, `${ROOT}/Plan.md`]
    const all = everything({ tabs: [here], active: 't1', recent })
    const rows = resting(all, { recent, active: 't1' }, () => null, 2)
    expect(rows.map(named)).toEqual(['Plan', 'Lecture 3'])
  })
})
describe('a row of the list', () => {
  test('is counted under the same key whether the note is open or not', () => {
    const plan = `${ROOT}/Plan.md`
    const [note] = candidates(world({ files: [file('Plan.md')] }))
    const [open] = candidates(world({ tabs: [tab('x', 'Plan', { path: plan })] }))
    expect(note?.key).toBe(`note:${plan}`)
    expect(open?.key).toBe(note?.key)
  })
  test('is there once, though a feature offers its command twice, and then the ticked one', () => {
    const twice = (checked: boolean) => command('theme:contrast', 'Theme: Contrast', { checked })
    const rows = candidates(world({ commands: [twice(false), twice(true), twice(false)] })).map((one) => one.item)
    expect(rows.map((row) => row.kind === 'command' && row.command.checked)).toEqual([true])
  })
  test('is there for each of two commands that read the same', () => {
    const commands = [command('ai-account:work', 'AI account'), command('ai-account:home', 'AI account')]
    expect(candidates(world({ commands }))).toHaveLength(2)
  })
  test('is there once for a note that lies in two spaces, one inside the other', () => {
    const files = [file('Uni/Plan.md')]
    expect(candidates(world({ files, elsewhere: [{ root: `${ROOT}/Uni`, files }] }))).toHaveLength(1)
  })
  test('is there for each heading, also where two read the same', () => {
    const again = [3, 9].map((line) => ({ line, text: 'Solution', level: 2 }))
    const names = headingCandidates(again, true).map((one) => one.item.name)
    expect(new Set(names).size).toBe(2)
  })
})
describe('the rows built again while the palette is open', () => {
  const readOf = (all: ReturnType<typeof candidates>, path: string) => all.find((one) => one.item.path === path)?.also
  test('read only the notes whose entries changed', () => {
    const [plan, lecture, tax] = [file('Plan.md'), file('Uni/Lecture 3.md'), file('Home/Tax.md')]
    const before = candidates(world({ files: [plan, lecture, tax] }))
    const renamed = file('Home/Taxes.md')
    const after = candidates(world({ files: [plan, lecture, renamed] }))
    expect(readOf(after, plan.path)).toBe(readOf(before, plan.path))
    expect(readOf(after, lecture.path)).toBe(readOf(before, lecture.path))
    expect(readOf(after, renamed.path)).toEqual(['home/taxes'])
  })
  test('still say which names two notes share, and the notes used lately still lead', () => {
    const files = [file('Uni/Plan.md'), file('Home/Tax.md'), file('Plan.md')]
    candidates(world({ files }))
    const again = candidates(world({ files, recent: [`${ROOT}/Plan.md`, `${ROOT}/Home/Tax.md`] }))
    const notes = again.flatMap((one) => (one.item.kind === 'note' ? [one.item] : []))
    expect(notes.map((one) => one.path.replace(/^.*\//, ''))).toEqual(['Plan.md', 'Tax.md', 'Plan.md'])
    expect(notes.map((one) => one.shared)).toEqual([true, false, true])
  })
})
describe('the headings of the note in front', () => {
  const HEADINGS = [
    { line: 0, text: 'Introduction', level: 1 },
    { line: 4, text: 'Method', level: 2 },
  ]
  test('come in only when typed for closely', () => {
    const all = [...everything(), ...headingCandidates(HEADINGS, false)]
    expect(ranked('introduction', all).map(named)).toContain('# Introduction')
    expect(ranked('ion', all).map(named)).not.toContain('# Introduction')
  })
  test('of a very long note are listed a screenful at a time, and never overflow the stack', () => {
    const many = Array.from({ length: 200_000 }, (_, at) => ({
      line: at * 2,
      text: `Day ${String(at)}`,
      level: 2 + (at % 2),
    }))
    const rows = headingCandidates(many, true)
    expect(rows[1]?.item).toMatchObject({ depth: 1 })
    expect(ranked('', rows, MOST_PLACES)).toHaveLength(MOST_PLACES)
    expect(ranked('day 7', rows, MOST_PLACES).length).toBeLessThanOrEqual(MOST_PLACES)
  })
  test('read as the words they show, while each still goes to its own line (#2443)', () => {
    const marked = [
      { line: 7, text: 'See [the plan](https://example.com/plan) and **`Tax` [[Home/Tax|forms]]**', level: 2 },
    ]
    const rows = headingCandidates(marked, true)
    expect(rows.map((one) => one.item)).toEqual([
      { kind: 'place', key: null, name: 'place:7', line: 7, label: 'See the plan and Tax forms', depth: 0 },
    ])
    expect(ranked('plan and tax', rows).map(named)).toEqual(['# See the plan and Tax forms'])
  })
  test('sit under one another behind `#`', () => {
    const rows = headingCandidates(HEADINGS, true).map((one) => one.item)
    expect(rows.map((row) => row.depth)).toEqual([0, 1])
  })
})
describe('a command found by its other words (#1049)', () => {
  test('Send feedback, by feedback, bug or report', () => {
    const feedback = {
      ...command('feedback', 'Send feedback'),
      also: ['feedback', 'bug', 'report'],
    }
    const all = candidates(world({ files: FILES, commands: [...COMMANDS, feedback] }))
    for (const word of ['feedback', 'bug', 'report']) {
      expect(ranked(word, all).map(named)[0], word).toBe('> Send feedback')
    }
  })
})
describe('a website of the space', () => {
  const addressOf = (path: string) =>
    path === `${ROOT}/Moodle.url` ? 'https://moodle-app2.let.ethz.ch/my/courses' : null
  test('is found by its address as well as its name, as the address field finds it (#1059)', () => {
    expect(top('ethz', { addressOf }, 1)).toEqual(['Moodle.url'])
    expect(top('courses', { addressOf }, 1)).toEqual(['Moodle.url'])
  })
  test('and not by an address it does not have', () => {
    expect(top('ethz', {}, 1)).not.toEqual(['Moodle.url'])
  })
})
describe('hosts', () => {
  const host = (id: string, group: string | null) => ({
    id,
    name: id,
    also: [],
    detail: null,
    group,
    colour: null,
  })
  const hosts = [host('pi', 'Home'), host('nas', 'Home'), host('build', null)]
  test('a group is a row of its own that opens all of it, found by its name', () => {
    const all = candidates(world({ hosts }))
    expect(ranked('home', all).map(named)).toEqual(['hosts Home', 'host pi', 'host nas'])
    const group = all.find((one) => one.item.kind === 'group')?.item
    expect(group?.kind === 'group' && group.hosts.map((one) => one.id)).toEqual(['pi', 'nas'])
    expect(group?.key).toBe('hosts:Home')
    expect(all.filter((one) => one.item.kind === 'group')).toHaveLength(1)
  })
})
