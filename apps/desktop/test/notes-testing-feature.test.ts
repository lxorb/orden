import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const TAURI = fileURLToPath(new URL('../src-tauri', import.meta.url))
const CRATES = join(TAURI, 'crates')
const NOTES = join(CRATES, 'notes', 'Cargo.toml')
const manifests = [
  join(TAURI, 'Cargo.toml'),
  ...readdirSync(CRATES)
    .map((one) => join(CRATES, one, 'Cargo.toml'))
    .filter(existsSync),
]
function turnedOn(manifest: string, own: boolean): string[] {
  let section = ''
  return manifest.split('\n').flatMap((line, at) => {
    const head = /^\s*\[([^\]]+)\]/.exec(line)
    if (head) section = head[1] ?? ''
    if (!line.includes('testing') || section.replace(/\.orden-notes$/, '').endsWith('dev-dependencies')) return []
    const said = `${at + 1}: ${line.trim()}`
    if (own) return line.trim() === 'testing = []' && section === 'features' ? [] : [said]
    return line.includes('orden-notes') || section.endsWith('.orden-notes') ? [said] : []
  })
}
test('the notes crate runs on a clock set ahead only in tests: its testing feature is asked for by dev-dependencies alone', () => {
  const found = manifests.flatMap((path) =>
    turnedOn(readFileSync(path, 'utf8'), path === NOTES).map((one) => `${path.slice(TAURI.length + 1)}:${one}`),
  )
  expect(found).toEqual([])
})
test('a dependency, a feature or a default that turns it on in a build is caught', () => {
  const asked = [
    '[dependencies]',
    'orden-notes = { path = "../notes", features = ["testing"] }',
    '[features]',
    'probe = ["orden-notes/testing"]',
    "[target.'cfg(unix)'.dependencies.orden-notes]",
    'features = ["testing"]',
    '[dev-dependencies]',
    'orden-notes = { path = "../notes", features = ["testing"] }',
  ].join('\n')
  expect(turnedOn(asked, false).map((one) => one.split(':')[0])).toEqual(['2', '4', '6'])
  expect(turnedOn('[features]\ntesting = []\ndefault = ["testing"]\n', true)).toEqual(['3: default = ["testing"]'])
})
