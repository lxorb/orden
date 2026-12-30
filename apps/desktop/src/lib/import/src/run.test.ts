import 'fake-indexeddb/auto'
import { providePort } from '@orden/contracts'
import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { SpaceRoles } from '../../../../test/roles'
import { sourceOf, type Source } from './sources'

const { desk, disk, emptied, put, under, words } = await import('../test/disk')
vi.mock('../../platform/src/tauri', () => ({
  invoke: (command: string, args: Record<string, unknown>) => disk.invoke(command, args),
  joinPath: (dir: string, relative: string) => `${dir}/${relative}`,
  isNative: false,
  isDesktop: false,
  platform: () => 'linux',
}))
vi.mock('../../workspace/src/api', () => ({
  workspace: desk,
  firstVisiting: () => Promise.resolve({ firstVisit: { fresh: false, answered: () => undefined } }),
}))
vi.mock('../../sync-store/src/api', () => ({ sync: { nudge: () => undefined } }))
const { ImportRun, runs, startImport } = await import('./run.svelte')
const { busy } = await import('../../ui-kit/src/api')
const readOnly = new SpaceRoles()
const file = (path: string, body = 'x'): Source => sourceOf(path, new TextEncoder().encode(body))
const VAULT = [file('.obsidian/app.json', '{}')]
const MINE = { id: 'mine', name: 'Mine', root: '/Mine' }
const THEIRS = { id: 'theirs', name: 'Theirs', root: '/Theirs' }
const brain = (sources: Source[]) => ({
  name: 'Brain',
  label: 'my vault',
  where: '/Users/me/Brain',
  read: async () => ({ sources }),
})
async function brought(sources: Source[]) {
  const run = new ImportRun(brain(sources))
  runs.set(run.id, run)
  await run.start()
  return run
}
beforeEach(async () => {
  await emptied()
  readOnly.clear()
  runs.clear()
  busy.troubles.only()
  desk.spaces = [MINE]
  desk.activeSpaceId = 'mine'
  desk.recorded.length = desk.came.length = desk.opened.length = desk.closed.length = desk.tabIn.length = 0
  await put('/Mine/Old.md', 'old')
})
describe('an import', () => {
  test('is done in one step, in a folder of its own, which opens on its first note', async () => {
    const run = await brought([file('Deep/Spec.md'), file('Map.canvas', '{}'), file('README.md', 'Read')])
    expect(run.phase).toBe('done')
    expect(run.tally).toEqual({ notes: 2, files: 1, skipped: 0, failed: 0 })
    expect(run.fraction).toBe(1)
    expect(await under('/Mine')).toEqual([
      '/Mine/Brain/Deep/Spec.md',
      '/Mine/Brain/Map.canvas',
      '/Mine/Brain/README.md',
      '/Mine/Old.md',
    ])
    expect(desk.opened).toEqual([])
    await run.show()
    expect([desk.closed, desk.opened]).toEqual([['tab-import'], ['/Mine/Brain/README.md']])
  })
  test('of a vault is a space of its own, under a free name, which knows it was one and keeps the words of its notes', async () => {
    const plan = 'See [[Deep/Spec]].\n\n- [ ] Ship it 📅 2026-10-06\n'
    const templates = file('.obsidian/templates.json', '{"folder":"Extras"}')
    const run = await brought([...VAULT, templates, file('Plan.md', plan), file('Deep/Spec.md')])
    expect([run.phase, run.name, desk.activeSpaceId, desk.tabIn]).toEqual(['done', 'Brain', 'Brain', ['Brain']])
    expect(run.tally).toEqual({ notes: 2, files: 0, skipped: 0, failed: 0 })
    expect(await under('/Brain')).toEqual(['/Brain/.vault.json', '/Brain/Deep/Spec.md', '/Brain/Plan.md'])
    expect([await words('/Brain/.vault.json'), await words('/Brain/Plan.md')]).toEqual(['{"folder":"Extras"}', plan])
    await run.show()
    expect(desk.opened).toEqual(['/Brain/Plan.md'])
    await brought([...VAULT, file('Plan.md', 'again')])
    expect(await words('/Brain 2/Plan.md')).toBe('again\n')
    expect(await under('/Mine')).toEqual(['/Mine/Old.md'])
    expect(await disk.invoke('list_spaces', {})).toHaveLength(3)
  })
  test('whose space or folder cannot be made says why, in the import alone, though the crate says it in a bare string', async () => {
    const said: string[] = []
    onTestFinished(providePort('shell.notice', { say: (words) => said.push(words) }))
    const why = 'cannot rename Brain: Access is denied. (os error 5)'
    const refused = vi.fn().mockRejectedValue(why)
    disk.before = (command): unknown => (/^rename_(space|note)$/.test(command) ? refused() : undefined)
    for (const sources of [[...VAULT, file('Plan.md')], [file('Plan.md')]]) {
      const run = await brought(sources)
      expect([run.phase, run.error, said]).toEqual(['failed', why, []])
    }
    expect(await under('/')).toEqual(['/Mine/Old.md'])
  })
  test('takes away the half another one left when the app was killed, in any space and beside the spaces', async () => {
    desk.spaces = [MINE, { id: 'other', name: 'Other', root: '/Other' }]
    await disk.invoke('create_space', { name: 'Other' })
    for (const at of ['', '/Mine', '/Other']) await put(`${at}/.import.orden.tmp/Left.md`, 'half')
    expect(await disk.invoke('list_spaces', {})).toHaveLength(2)
    await brought([file('A.md')])
    expect(await under('/')).toEqual(['/Mine/Brain/A.md', '/Mine/Old.md'])
  })
  test('lands in a space that takes it where the open one is shared to be read, and in a new one where none does', async () => {
    readOnly.add('/Theirs')
    desk.spaces = [THEIRS, MINE]
    desk.activeSpaceId = 'theirs'
    await brought([file('A.md')])
    expect(await disk.there('/Mine/Brain/A.md')).toBe(true)
    desk.spaces = []
    desk.activeSpaceId = null
    await brought([file('A.md')])
    expect(await under('/Notes')).toEqual(['/Notes/Brain/A.md'])
  })
  test('changes no setting, whatever the app it came from had set', async () => {
    const { modes } = await import('../../modes/src/api')
    const { shortcuts } = await import('../../shortcuts/src/api')
    const settings = () => [modes.quietMarks, shortcuts.preset]
    const before = settings()
    await brought([file('.obsidian/app.json', '{"vimMode":true,"strictLineBreaks":true}'), file('Home.md')])
    expect(settings()).toEqual(before)
  })
  test.each([
    ['settings and trash', [...VAULT, file('.trash/Old.md')], 'Nothing in there can be read as notes.'],
    ['what no format reads', [file('Film.mp4')], 'Nothing in there can be read as notes.'],
    [
      'notes still in iCloud',
      [...VAULT, file('.Plan.md.icloud'), file('.Budget.md.icloud')],
      'Nothing in there can be read as notes. 2 files are in iCloud rather than on this Mac',
    ],
  ])('holding nothing but %s makes no folder and no space, and says why', async (_, sources, why) => {
    const run = await brought(sources)
    expect([run.phase, run.error, desk.spaces]).toEqual(['failed', why, [MINE]])
    expect(await under('/Mine')).toEqual(['/Mine/Old.md'])
  })
  test('names every file it failed or left behind and brings the rest, one file after another', async () => {
    const order: string[] = []
    const film = (path: string): Source => ({
      ...file(path),
      bytes: async () => (order.push(`read ${path}`), new Uint8Array([1])),
    })
    const broken: Source = {
      ...file('Scan.tiff'),
      bytes: () => Promise.reject(new Error('Scan.tiff could not be read.')),
    }
    disk.before = async (command, args) => {
      const path = String(args.path)
      if (command === 'write_bytes') order.push(`write ${path.split('/').pop()}`)
      if (command === 'write_bytes' && path.endsWith('full.png')) throw new Error('disk full')
      if (command === 'read_file' && path.endsWith('garbled.png')) return new Uint8Array([1, 2, 3]).buffer
    }
    const run = await brought([
      ...VAULT,
      film('1.mp4'),
      film('2.mp4'),
      broken,
      file('full.png'),
      file('garbled.png'),
      file('.Plan.md.icloud'),
      file('Home.md'),
    ])
    expect(order.slice(0, 4)).toEqual(['read 1.mp4', 'write 1.mp4', 'read 2.mp4', 'write 2.mp4'])
    expect(run.prompt).toBe(
      [
        'I am importing my vault (/Users/me/Brain) into “Brain” in Orden.',
        '1 note and 2 other files were imported. 1 file was skipped and 3 failed.',
        '',
        'These files failed:',
        '- Scan.tiff: Could not be read.',
        '- full.png: Disk full',
        '- garbled.png: What was written differs from the source.',
        '',
        'These files were skipped:',
        '- 1 file is in iCloud rather than on this Mac',
        '',
        'Fix these files in the source so Orden can import them, or tell me why they can’t be imported.',
      ].join('\n'),
    )
  })
  test('lists a file its format does not read as skipped', async () => {
    const run = await brought([file('Costs.csv', 'What,Euro\nTent,90'), file('Map.png')])
    expect(run.format).toBe('table')
    expect(run.rows).toContainEqual({ kind: 'skipped', path: 'Map.png' })
  })
  test.each(['reading', 'writing'] as const)('cancelled while %s leaves the space as it was', async (phase) => {
    let release = (): void => undefined
    const held = new Promise<void>((go) => (release = go))
    const slow: Source = { ...file('Slow.md'), text: () => held.then(() => 'slow') }
    if (phase === 'writing')
      disk.before = (_, args) => (String(args.path).endsWith('B.md') ? held.then(() => undefined) : undefined)
    const run = new ImportRun(brain([...VAULT, file('A.md'), file('B.md'), ...(phase === 'reading' ? [slow] : [])]))
    runs.set(run.id, run)
    const running = run.start()
    await vi.waitFor(() => expect([run.phase, run.done > 0]).toEqual([phase, true]))
    const cancelling = run.cancel()
    release()
    await Promise.all([running, cancelling])
    expect(await under('/')).toEqual(['/Mine/Old.md'])
    expect([runs.size, desk.closed, desk.recorded]).toEqual([0, ['tab-import'], []])
  })
  test('started while another runs waits for it, and each has a folder of its own', async () => {
    await Promise.all([startImport(brain([file('A.md', 'one')])), startImport(brain([file('A.md', 'two')]))])
    expect(await words('/Mine/Brain/A.md')).toBe('one\n')
    expect(await words('/Mine/Brain 2/A.md')).toBe('two\n')
  })
})
describe('a browser brought in', () => {
  test('lists the pages it landed and what stayed behind, and opens its space', async () => {
    desk.spaces.push(THEIRS)
    await put('/Theirs/Favourites/Home.url', '')
    const run = new ImportRun({
      label: 'Safari',
      land: async (told) => {
        told.landed.push('Favourites/Home.url')
        told.lost.push('Saved tab groups stay in Safari')
        return THEIRS
      },
    })
    await run.start()
    expect([run.phase, run.name, desk.activeSpaceId]).toEqual(['done', 'Theirs', 'theirs'])
    expect(run.tally).toEqual({ notes: 1, files: 0, skipped: 1, failed: 0 })
  })
  test('that fails says why', async () => {
    const land = () => Promise.reject(new Error('the disk is full'))
    expect(await startImport({ label: 'Safari', land })).toBe('the disk is full')
    expect([busy.trouble, runs.size]).toEqual(['the disk is full', 0])
  })
})
