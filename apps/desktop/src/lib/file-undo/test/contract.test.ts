import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { FileActions, type FileStep } from '../src/api'

const SRC = join(import.meta.dirname, '../src')
describe('the module stands on its own', () => {
  test('reaches no app module but the platform, the file ops, the quit and the session', () => {
    const reached = readdirSync(SRC)
      .filter((name) => name.endsWith('.ts') && !name.includes('.test.'))
      .flatMap((name) =>
        [...readFileSync(join(SRC, name), 'utf8').matchAll(/from '(\.\.[^']*)'/g)].map((found) => found[1]),
      )
    expect([...new Set(reached)].sort()).toEqual([
      '../../file-ops/src/api',
      '../../parting/src/api',
      '../../platform/src/api',
      '../../session/src/api',
    ])
  })
})
describe('the record of what can be undone', () => {
  test('keeps the last twenty steps, and a new step forgets what could be redone', () => {
    const undone = new FileActions()
    for (let one = 0; one < 25; one += 1) undone.record({ kind: 'create', path: `/s/${one}.md` })
    expect(undone.stack).toHaveLength(20)
    undone.drop()
    expect(undone.next).toEqual({ kind: 'create', path: '/s/24.md' })
    undone.record({ kind: 'create', path: '/s/new.md' })
    expect(undone.next).toBeUndefined()
  })
  test('a batch is one step, recorded once it lands', async () => {
    const undone = new FileActions()
    await undone.batch(async () => {
      undone.record({ kind: 'create', path: '/s/A.md' })
      undone.record({ kind: 'create', path: '/s/B.md' })
      expect(undone.stack).toHaveLength(0)
    })
    expect(undone.stack).toHaveLength(1)
    expect(undone.last?.kind).toBe('many')
  })
  test('a moved file is followed by the steps that name it', async () => {
    const undone = new FileActions()
    undone.record({ kind: 'create', path: '/s/A.md' })
    await undone.moved('/s/A.md', '/s/B.md')
    expect(undone.last).toEqual({ kind: 'create', path: '/s/B.md' })
  })
  test('an archived row and what an undo put back are followed too', async () => {
    const undone = new FileActions()
    const archived = { kind: 'archive' as const, root: '/s', archived: ['Old'], restored: ['Old/Plan.md'], closed: [] }
    undone.record(archived, { kind: 'delete', path: '/s/Old/Trip', content: '', restored: ['/s/Old/Trip/a.md'] })
    await undone.moved('/s/Old', '/s/Older')
    await undone.moved('/s', '/t')
    expect(undone.last).toMatchObject({
      steps: [
        { root: '/t', archived: ['Older'], restored: ['Older/Plan.md'] },
        { path: '/t/Older/Trip', restored: ['/t/Older/Trip/a.md'] },
      ],
    })
  })
  test('what was put back from Recently deleted is neither undone nor done again', () => {
    const undone = new FileActions()
    const made: FileStep = { kind: 'create', path: '/s/A.md', content: 'a', trashId: 't1' }
    undone.record(made)
    undone.drop()
    undone.forget('t1')
    expect(undone.canRedo).toBe(false)
    undone.record({ kind: 'delete', path: '/s/A.md', content: 'a', trashId: 't2' })
    undone.forget('t2')
    expect(undone.last).toBeUndefined()
  })
  test('what one act leads to is in the step of that act, also with other steps in between', async () => {
    const undone = new FileActions()
    const made = (path: string): FileStep => ({ kind: 'create', path })
    const cause = undone.made('/s/A.md')
    undone.record(made('/s/B.md'))
    await undone.inTurn(async () => {
      undone.recordFor(cause.act, made('/s/C.md'))
      await undone.within(() => undone.step(async () => undone.record(made('/s/D.md'))), cause)
    })
    expect(undone.stack).toEqual([
      { kind: 'many', steps: [made('/s/A.md'), made('/s/C.md'), made('/s/D.md')] },
      made('/s/B.md'),
    ])
  })
})
