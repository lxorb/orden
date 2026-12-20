import { expect, test } from 'vitest'
import * as api from '../src/lib/web-backend/src/api'
import { keptAnswers, NONE_KEPT } from './kept-none'

test('a phone build without the web backend says nothing is kept, as the real code says with nothing mounted', async () => {
  expect(__WEB_BACKEND__).toBe(false)
  expect(await keptAnswers()).toEqual(NONE_KEPT)
  const folders = [{ name: 'Home', path: '/data/user/0/so.orden.track/files/Spaces/Home' }]
  expect(await api.listedWith(folders)).toEqual(folders)
  expect(await api.keptCameFrom()).toEqual([])
})
test('and refuses everything else, which only a browser or a desktop asks', async () => {
  await expect(api.webInvoke('read_tree')).rejects.toThrow('carries no web backend')
  await expect(api.internalInvoke('read_tree')).rejects.toThrow('carries no web backend')
})
