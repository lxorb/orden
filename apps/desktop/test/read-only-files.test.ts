import { providePort } from '@orden/contracts'
import { mergedOn } from '@orden/sync-core'
import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { freshAnswer, memoryStorage } from './disk'
import { tokenOf, withLook } from './look'

const files = new Map<string, string>()
const asked: string[] = []
let theirsShut = false
const shut = (path: string) => theirsShut && (path === '/theirs' || path.startsWith('/theirs/'))
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const read = (path: string) => {
  const held = files.get(path)
  if (held === undefined) throw new Error(`no such file: ${path}`)
  return held
}
const wrote = (args: Record<string, unknown>, words: string) => (files.set(text(args.path), words), freshAnswer(args))
const answers: Record<string, (args: Record<string, unknown>, path: string) => unknown> = {
  read_note: (_args, path) => read(path),
  read_file: (_args, path) => new TextEncoder().encode(read(path)).buffer,
  file_stamp: (_args, path) => (files.has(path) ? { modified: 1, len: 1 } : null),
  write_note: (args) => wrote(args, text(args.content)),
  write_bytes: (args) => wrote(args, new TextDecoder().decode(args.bytes as Uint8Array)),
  copy_path: ({ from, to }) => void files.set(text(to), read(text(from))),
  rename_note: ({ from, to }) => {
    files.set(text(to), read(text(from)))
    files.delete(text(from))
  },
  delete_note: (_args, path) => void files.delete(path),
  trash_item: (_args, path) => (files.delete(path), { id: 't' }),
  read_tree: ({ root }) => {
    const entry = (path: string, is_dir: boolean, children: object[]) => {
      return { name: path.slice(path.lastIndexOf('/') + 1), path, is_dir, modified: 0, created: 0, children }
    }
    const inside = [...files.keys()].filter((path) => path.startsWith(`${text(root)}/`))
    if (!inside.length) throw new Error('root is not a directory')
    return entry(
      text(root),
      true,
      inside.map((path) => entry(path, false, [])),
    )
  },
}
vi.mock('../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: withLook(async (command: string, args: Record<string, unknown> = {}) => {
    asked.push(command)
    return answers[command]?.(args, text(args.path))
  }),
}))
vi.mock('../src/lib/sharing/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/sharing/src/sharing.svelte')>()),
  canWriteAt: (path: string) => !shut(path),
}))
vi.stubGlobal('localStorage', memoryStorage())
const { workspace, acrossStarting } = await import('../src/lib/workspace/src/api')
await (await acrossStarting()).startAcross()
providePort('writes.gate', {
  refuses: (path) => (shut(path) ? 'read' : null),
  holdsSpaceAt: (path) => path === '/theirs' || path === '/mine',
})
await import('../src/lib/sync-client/src/api')
const { downFor } = await import('../src/lib/documents/src/api')
const { prompt } = await import('../src/lib/ui-kit/src/api')
const holdSpaces = (...spaces: { id: string; name: string; root: string }[]) => workspace.changeSpaces(() => spaces)
const PLAN = '/theirs/Plan.md'
const answering = async (act: Promise<unknown>, yes: boolean) => {
  await vi.waitFor(() => expect(prompt.open).toBe(true))
  expect(prompt.title).toBe('Make your own copy of Plan?')
  if (yes) prompt.submit()
  else prompt.dismiss()
  return act
}
beforeEach(async () => {
  files.clear()
  files.set(PLAN, '# Plan')
  files.set('/mine/Mine.md', '# Mine')
  theirsShut = false
  holdSpaces({ id: 'theirs', name: 'Theirs', root: '/theirs' }, { id: 'mine', name: 'Mine', root: '/mine' })
  workspace.activeSpaceId = 'theirs'
  workspace.tabs = []
  await workspace.loadTree()
  asked.length = 0
})
describe('in a space shared to be read', () => {
  beforeEach(() => {
    theirsShut = true
  })
  test.each([
    ['carried there', () => workspace.moveMany([PLAN], '/mine')],
    [
      'its tab dropped there',
      async () => {
        await workspace.open(PLAN)
        await workspace.copyOwn(workspace.active!.note, '/mine')
      },
    ],
  ])('a note is copied into the reader’s own space when they say so, %s', async (_how, act) => {
    await answering(workspace.moveMany([PLAN], '/mine'), false)
    expect(files.has('/mine/Plan.md')).toBe(false)
    await answering(act(), true)
    expect([files.get(PLAN), files.get('/mine/Plan.md')]).toEqual(['# Plan', '# Plan'])
  })
})
const elapse = (ms: number) => vi.advanceTimersByTimeAsync(ms)
async function settle() {
  await elapse(3000)
  await workspace.writesSettled()
}
async function opened(path: string) {
  await workspace.open(path)
  return workspace.active!.note
}
type Note = Awaited<ReturnType<typeof opened>>
const arrives = (note: Note, words: string) =>
  note.live.arrived([{ from: note.latest.length, to: note.latest.length, insert: words }])
const late = async (note: Note, path: string, caught: string) => {
  const now = files.get(path) ?? ''
  await downFor(note, path)(caught, { kind: 'text', text: now, token: tokenOf(now) }).catch(() => null)
}
const fakeTime = () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  onTestFinished(() => void vi.useRealTimers())
}
test('an open note writes what another changed once', async () => {
  fakeTime()
  arrives(await opened('/mine/Mine.md'), ' and more')
  await settle()
  expect(files.get('/mine/Mine.md')).toBe('# Mine and more')
  expect(asked.filter((one) => one === 'write_note')).toHaveLength(1)
})
describe('an open note in a space shared to be read', () => {
  test.each<[string, (note: Note) => unknown, string, string, boolean]>([
    ['writes what the owner changed', (note) => arrives(note, ' for May'), '# Plan for May', '# Plan for May', false],
    [
      'writes what arrived after the words on disk were taken in',
      (note) => {
        arrives(note, ' for May')
        note.tookWhole('# Plan for June')
        arrives(note, '!')
      },
      '# Plan for June!',
      '# Plan for June!',
      false,
    ],
    [
      'writes no word of the person’s, nor what arrived beside it, and keeps both',
      (note) => {
        note.replace('# Plan, mine', true)
        arrives(note, ' and theirs')
      },
      '# Plan',
      '# Plan, mine and theirs',
      true,
    ],
    ['puts back no version', () => workspace.restoreVersion('# Old', workspace.active!), '# Plan', '# Plan', false],
    [
      'writes what arrives after links were retargeted, over stale words read again',
      async (note) => {
        note.replace('stale words', false)
        await workspace.retarget('/theirs/Gone.md', '/theirs/Here.md')
        arrives(note, ' A')
      },
      '# Plan A',
      '# Plan A',
      false,
    ],
    [
      'goes the person’s way without the sync lane, and loses nothing',
      async (note) => {
        const { needPort } = await import('@orden/contracts')
        const lane = needPort('writes.arrived')
        providePort('writes.arrived', lane)()
        onTestFinished(() => void providePort('writes.arrived', lane))
        arrives(note, ' for May')
      },
      '# Plan',
      '# Plan for May',
      true,
    ],
  ])('%s', async (what, act, onDisk, shown, dirty) => {
    fakeTime()
    const path = `/theirs/${what}.md`
    files.set(path, '# Plan')
    const note = await opened(path)
    theirsShut = true
    await act(note)
    await settle()
    expect([files.get(path), note.latest, note.dirty]).toEqual([onDisk, shown, dirty])
  })
  test('in any order of arrivals, the person’s changes, takings in and late saves, the file only ever holds what arrived, in order', async () => {
    fakeTime()
    theirsShut = true
    let seed = 2264
    const next = (below: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % below
    let reachedRuns = 0
    for (let run = 0; run < 300; run++) {
      const path = `/theirs/Run ${String(run)}.md`
      files.set(path, '# Plan')
      const note = await opened(path)
      const allowed = ['# Plan']
      const caught: string[] = []
      const log: string[] = []
      let reached = 0
      const theirs = () => allowed.at(-1)!
      const steps: Record<string, (n: number) => unknown> = {
        arrived(n) {
          arrives(note, ` A${String(n)}`)
          allowed.push(`${theirs()} A${String(n)}`)
        },
        typed: (n) => note.replace(`MINE${String(n)} ${note.latest}`, true),
        typedBack: () => note.replace(note.latest.replace(/ A\d+|MINE\d+ /, ''), true),
        byTool(n) {
          const words = `MINE${String(n)} `
          note.edited([{ from: 0, to: 0, insert: words }], words + note.latest)
          void workspace.saveNow(note, path)
        },
        tookWhole() {
          files.set(path, theirs())
          const [base, mine] = [note.onDisk ?? '', note.latest]
          note.tookWhole(mine === base ? theirs() : mergedOn(base, mine, theirs()))
        },
        readAgain() {
          if (note.dirty) return
          files.set(path, theirs())
          note.readFromDisk(theirs())
        },
        caught: () => caught.push(note.latest),
        lateSave: () => late(note, path, caught[next(caught.length || 1)] ?? note.latest),
        settle,
        waits: () => elapse(next(2000)),
      }
      const kinds = ['arrived', 'arrived', ...Object.keys(steps)]
      const check = () => {
        const at = allowed.indexOf(files.get(path)!)
        expect(at >= reached ? '' : `run ${String(run)}: ${files.get(path)!} after ${log.join(' ')}`).toBe('')
        reached = at
      }
      for (let left = 1 + next(12), n = 1; left > 0; left--, n++) {
        const kind = kinds[next(kinds.length)]!
        log.push(kind)
        await steps[kind]!(n)
        check()
      }
      await settle()
      check()
      if (reached > 0) reachedRuns++
    }
    expect(reachedRuns).toBeGreaterThan(60)
  }, 120_000)
})
