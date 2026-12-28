import { describe, expect, test, vi } from 'vitest'
import { disk as machineDisk, machine } from '../../../../test/machine'
import { AGENTS_SEED } from '../../agents-seed/src/api'
import { type Listed, seedsGone, untouchedSeedSpace } from './seed-space'
import { WELCOME } from '@orden/contracts'

vi.mock('../../platform/src/tauri', (original) => machine(original))

const ROOT = '/spaces/Notes'
function file(name: string, root = ROOT): Listed {
  return { path: `${root}/${name}`, is_dir: false, children: [] }
}
function space(children: Listed[], root = ROOT): Listed {
  return { path: root, is_dir: true, children }
}
function disk(trees: Record<string, Listed>, words: Record<string, string>) {
  return {
    tree: (root: string) => Promise.resolve(trees[root] ?? null),
    note: (path: string) => Promise.resolve(words[path] ?? null),
  }
}
const SEEDS = {
  [`${ROOT}/Read me.md`]: WELCOME,
  [`${ROOT}/AGENTS.md`]: AGENTS_SEED,
}
describe('the default space', () => {
  test('holding only the welcome note and AGENTS.md as written is untouched', async () => {
    const read = disk({ [ROOT]: space([file('Read me.md'), file('AGENTS.md')]) }, SEEDS)
    expect(await untouchedSeedSpace(ROOT, [ROOT], read)).toBe(ROOT)
  })
  test('with fewer of them, the welcome note deleted, is untouched still', async () => {
    const read = disk({ [ROOT]: space([file('AGENTS.md')]) }, SEEDS)
    expect(await untouchedSeedSpace(ROOT, [ROOT], read)).toBe(ROOT)
  })
  test('with a word typed into the welcome note is the reader’s', async () => {
    const read = disk({ [ROOT]: space([file('Read me.md')]) }, { [`${ROOT}/Read me.md`]: `${WELCOME}\nmy own line\n` })
    expect(await untouchedSeedSpace(ROOT, [ROOT], read)).toBeNull()
  })
  test('with a note, a picture or a folder added is the reader’s', async () => {
    for (const added of [file('Plan.md'), file('shot.png')]) {
      const read = disk({ [ROOT]: space([file('Read me.md'), added]) }, { ...SEEDS, [added.path]: 'mine' })
      expect(await untouchedSeedSpace(ROOT, [ROOT], read), added.path).toBeNull()
    }
    const folder: Listed = { path: `${ROOT}/Ideas`, is_dir: true, children: [] }
    const read = disk({ [ROOT]: space([file('Read me.md'), folder]) }, SEEDS)
    expect(await untouchedSeedSpace(ROOT, [ROOT], read)).toBeNull()
  })
  test('renamed is the reader’s, though it holds only the seeds', async () => {
    const renamed = '/spaces/Journal'
    const read = disk(
      { [renamed]: space([file('Read me.md', renamed)], renamed) },
      { [`${renamed}/Read me.md`]: WELCOME },
    )
    expect(await untouchedSeedSpace(ROOT, [renamed], read)).toBeNull()
  })
  test('is never a space the reader made, whatever it is called', async () => {
    const read = disk({ [ROOT]: space([file('AGENTS.md')]) }, SEEDS)
    expect(await untouchedSeedSpace(null, [ROOT], read)).toBeNull()
    expect(await untouchedSeedSpace('/spaces/Other', [ROOT], read)).toBeNull()
  })
  test('that cannot be read is the reader’s', async () => {
    const unreadable = disk({ [ROOT]: space([file('Read me.md')]) }, {})
    expect(await untouchedSeedSpace(ROOT, [ROOT], unreadable)).toBeNull()
    expect(await untouchedSeedSpace(ROOT, [ROOT], disk({}, {}))).toBeNull()
    const inPart = disk({ [ROOT]: { ...space([file('Read me.md')]), unlisted: true } }, SEEDS)
    expect(await untouchedSeedSpace(ROOT, [ROOT], inPart)).toBeNull()
  })
})
test('only the seeds leave the default space, and one with words typed into it stays', async () => {
  const [welcome, agents, mine] = ['Read me.md', 'AGENTS.md', 'Page.md'].map((name) => `${ROOT}/${name}`)
  const gone: string[] = []
  const taken = async (typed: Record<string, string>) => {
    machineDisk.reset()
    machineDisk.folders.add(ROOT)
    for (const [path, words] of [
      [welcome, WELCOME],
      [agents, AGENTS_SEED],
      [mine, 'mine'],
    ] as const)
      machineDisk.files.set(path ?? '', words)
    gone.length = 0
    await seedsGone(ROOT, {
      documentAt: (path) => (typed[path] === undefined ? null : { text: typed[path] }),
      holdingWrites: (_path, run) => run(),
      fileGone: (path) => Promise.resolve(void gone.push(path)),
    })
    return [...machineDisk.files.keys()]
  }
  expect(await taken({})).toEqual([mine])
  expect([...gone].sort()).toEqual([agents, welcome])
  expect(await taken({ [welcome ?? '']: `${WELCOME}more` })).toEqual([welcome, mine])
})
