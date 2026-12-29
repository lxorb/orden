import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { expect, vi } from 'vitest'
import type { Life } from './app-lives'

export * from './app-lives'
let used = false
export function nothingKept() {
  localStorage.clear()
  vi.stubGlobal('indexedDB', new IDBFactory())
  used = false
}
export async function firstStart(workspace: Life): Promise<void> {
  expect(used, 'a first start after another one needs nothingKept()').toBe(false)
  used = true
  localStorage.setItem('orden:seeded', 'yes')
  localStorage.setItem('orden:workspace', '{}')
  await workspace.restore()
}
