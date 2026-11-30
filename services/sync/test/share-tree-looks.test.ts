import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { OpsResponse } from '@orden/sync-core'
import { call, joined, signIn, testEnv, type TestEnv } from './harness'

interface Looked {
  id: string
  path: string
  icon?: string
  tint?: string
  bare?: boolean
}
interface TreeView {
  notes: Looked[]
  folders?: Record<string, { icon?: string; tint?: string }>
}
const OWNER = 'owner@example.com'
const FRIEND = 'friend@example.com'
let env: TestEnv
let owner: string
let space: string
let friend: string
let ids: Record<string, string>
let counter = 0
async function folder(parent: string | null, name: string): Promise<string> {
  counter += 1
  const id = `entry-${String(counter)}`
  const answer = await call<OpsResponse>(env, `/v2/spaces/${space}/ops`, {
    token: owner,
    body: { ops: [{ op: `op-${id}`, id, seen: 0, t: 'mkdir', parent, name }] },
  })
  expect(answer.json.results[0], answer.text).toMatchObject({ id })
  return id
}
async function note(path: string, content: string): Promise<string> {
  const answer = await call(env, `/v1/spaces/${space}/notes`, { token: owner, body: { path, content } })
  expect(answer.status, answer.text).toBe(201)
  return answer.json.note.id
}
async function tree(via: string, token = friend): Promise<TreeView> {
  const answer = await call<TreeView>(env, `/v1/shared/${ids[via] ?? via}/tree`, { token })
  expect(answer.status, answer.text).toBe(200)
  return answer.json
}
const at = (view: TreeView, path: string) => view.notes.find((one) => one.path === path)
beforeEach(async () => {
  env = testEnv()
  owner = await signIn(env, OWNER)
  space = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Uni' } })).json.space.id
  await call(env, `/v2/spaces/${space}/prepare`, { token: owner, method: 'POST' })
  const a = await folder(null, 'Analysis')
  await folder(a, 'Satz')
  await folder(a, 'Bilder')
  await folder(null, 'Beside')
  ids = {
    root: await note('Analysis/Analysis.md', '---\nicon: rocket\nicon-color: red\n---\n# Analysis\n\nWords.\n'),
    heading: await note('Analysis/Heading.md', '# Heading\n'),
    other: await note('Analysis/Other.md', '# Something else\n'),
    kept: await note('Analysis/Kept.md', '---\nicon: sun\n---\nWords.\n'),
    satz: await note('Analysis/Satz/Satz.md', ''),
    picture: await note('Analysis/Bilder/Eins.md', 'Words.\n'),
    lone: await note('Lone.md', 'Words.\n'),
  }
  env.db
    .prepare('update spaces set icons = ?, tints = ? where id = ?')
    .run(
      JSON.stringify({ 'Analysis/Satz': 'star', 'Analysis/Bilder': 'leaf', Beside: 'moon', Analysis: 'book' }),
      JSON.stringify({ 'Analysis/Bilder': 'green', Beside: 'blue' }),
      space,
    )
  env.db.prepare('update notes set meta = ? where id = ?').run(JSON.stringify({ icon: 'heart' }), ids.kept ?? '')
  friend = await joined(env, owner, space, FRIEND, 'read', { item: ids.root ?? '' })
})
afterEach(() => env.close())

describe('the shared tree carries what each row looks like for the owner (lxorb/orden-issues#1955)', () => {
  test('the icon and colour written in a note', async () => {
    expect(at(await tree('root'), 'Analysis.md')).toMatchObject({ icon: 'rocket', tint: 'red', bare: false })
  })
  test('the icon kept beside a note wins over the one written in it, as in the owner app', async () => {
    expect(at(await tree('root'), 'Kept.md')).toMatchObject({ icon: 'heart' })
  })
  test('a folder note wears its folder icon, and a folder without one has its own', async () => {
    const view = await tree('root')
    expect(at(view, 'Satz/Satz.md')).toMatchObject({ icon: 'star', bare: true })
    expect(view.folders).toEqual({
      '': { icon: 'book' },
      Satz: { icon: 'star' },
      Bilder: { icon: 'leaf', tint: 'green' },
    })
  })
  test('says which notes have no words of their own', async () => {
    const view = await tree('root')
    expect(at(view, 'Heading.md')?.bare).toBe(true)
    expect(at(view, 'Other.md')?.bare).toBe(false)
    expect(at(view, 'Bilder/Eins.md')?.bare).toBe(false)
  })
  test('reads a note whose summary is older than the looks', async () => {
    env.db.prepare('update notes set front = null, front_rev = 0 where id = ?').run(ids.root ?? '')
    env.db.prepare('update notes set front = ?, front_rev = 3 where id = ?').run('{}', ids.heading ?? '')
    const view = await tree('root')
    expect(at(view, 'Analysis.md')).toMatchObject({ icon: 'rocket', tint: 'red', bare: false })
    expect(at(view, 'Heading.md')?.bare).toBe(true)
  })
  test('tells nothing about folders outside the share', async () => {
    const view = await tree('root')
    expect(JSON.stringify(view)).not.toContain('moon')
    expect(JSON.stringify(view)).not.toContain('blue')
    const alone = await joined(env, owner, space, 'alone@example.com', 'read', { item: ids.lone ?? '' })
    const lone = await tree('lone', alone)
    expect(lone.folders).toBeUndefined()
    expect(JSON.stringify(lone)).not.toMatch(/star|leaf|book|moon/)
  })
})
