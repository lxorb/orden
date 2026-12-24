import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { type Captured, CRATE_ASKS } from './verbs'

function crate(name: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../../../../src-tauri/crates/agents/src/${name}`, import.meta.url)),
    'utf8',
  )
}
describe('the mirror of the crate agent verbs', () => {
  it('reads a capture as the crate answers it', () => {
    const fields = crate('verbs.rs').split('struct Captured {')[1]?.split('}')[0] ?? ''
    const written = [...fields.matchAll(/^\s*(\w+):/gm)].map((one) => one[1])
    const read: Required<Captured> = { url: '', title: '', html: '', png: '', pdf: '' }
    expect(written).toEqual(Object.keys(read))
  })
  it('names the window verbs the crate asks as the crate does', () => {
    const source = crate('verbs.rs') + crate('working.rs')
    const named = [...source.matchAll(/&str = "(agent\.[a-z_]+)";/g)].map((one) => one[1])
    expect(named).toEqual([...CRATE_ASKS])
  })
})
