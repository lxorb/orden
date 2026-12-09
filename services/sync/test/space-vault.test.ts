import { expect, test } from 'vitest'
import { call, joined } from './harness'
import { spaceField } from './space-field'

const { at, put, listed, reader, owned } = spaceField('vault')
owned(null, 'Extras/Vorlagen')
test('a space is no vault until a device tells it', async () => {
  expect(await listed()).toBeNull()
  expect((await put('')).json.vault).toBe('')
  expect(await listed()).toBe('')
})
test('a named templates folder beats none, and of two named ones the first told stays', async () => {
  await put('')
  expect((await put('Vorlagen')).json.vault).toBe('Vorlagen')
  expect((await put('Templates')).json.vault).toBe('Vorlagen')
  expect((await put('')).json.vault).toBe('Vorlagen')
  expect(await listed(await reader())).toBe('Vorlagen')
})
test('refuses what is not a folder of the space', async () => {
  for (const wrong of [null, 3, '../x', '/x', 'a\\b', 'x'.repeat(301), undefined]) {
    expect((await put(wrong)).status, String(wrong)).toBe(400)
  }
  expect(await listed()).toBeNull()
})
test('an older client that writes the space leaves it a vault', async () => {
  await put('Vorlagen')
  const renamed = await call(at.env, `/v1/spaces/${at.space}`, {
    method: 'PATCH',
    token: at.token,
    body: { name: 'Brain', icon: 'star' },
  })
  expect(renamed.json.space.vault).toBe('Vorlagen')
  await call(at.env, `/v1/spaces/${at.space}/excluded`, { method: 'PUT', token: at.token, body: { excluded: ['a'] } })
  expect(await listed()).toBe('Vorlagen')
})
test('a note shared alone says whether its space is a vault', async () => {
  const made = await call(at.env, `/v1/spaces/${at.space}/notes`, {
    token: at.token,
    body: { path: 'Plan.md', content: '- [ ] Ship 📅 2026-10-06\n' },
  })
  const friend = await joined(at.env, at.token, at.space, 'friend@example.com', 'read', { item: made.json.note.id })
  const vault = async () => {
    const { json } = await call<{ shared: { space: { vault: boolean } }[] }>(at.env, '/v1/shared', { token: friend })
    return json.shared.map((one) => one.space.vault)
  }
  expect(await vault()).toEqual([false])
  await put('')
  expect(await vault()).toEqual([true])
})
