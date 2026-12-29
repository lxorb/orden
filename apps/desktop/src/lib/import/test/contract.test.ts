import { expect, test } from 'vitest'
import { readShared } from '../src/api'

test('what another app shares is read as a note with a title, and a share of nothing is none', async () => {
  const items = [{ name: '', mime: 'text/plain', size: 0, text: 'Two lines\nabout it' }]
  await expect(readShared(JSON.stringify({ action: '', subject: 'The plan', items }))).resolves.toMatchObject({
    title: 'The plan',
    words: 'Two lines\nabout it',
    fitsInNote: true,
  })
  await expect(readShared('{"items":[]}')).resolves.toBeNull()
})
