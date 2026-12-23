import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { expect, test } from 'vitest'
import { code, SOURCE, walk } from './files'

const TAURI = join(import.meta.dirname, '../src-tauri')
const read = (dirs: string[], keep: (name: string) => boolean) =>
  dirs
    .flatMap((dir) => walk(join(TAURI, dir), keep, ['target', 'gen', 'node_modules']))
    .map((path) => ({ name: relative(TAURI, path).replaceAll('\\', '/'), text: readFileSync(path, 'utf8') }))
const rust = read(['src', 'crates'], (name) => name.endsWith('.rs'))
const tables = read(['.'], (name) => name.endsWith('Cargo.toml')).flatMap(({ name, text }) =>
  text.split(/^(?=\[)/m).map((table) => ({ name, header: table.split('\n', 1)[0]?.trim() ?? '', table })),
)

test('a command takes the webview that asked, never a WebviewWindow, which a window of several webviews is not', () => {
  const commands = rust.flatMap(({ name, text }) =>
    [...text.matchAll(/#\[tauri::command[^\]]*\]([^{]*)\{/g)].map((one) => `${name}: ${one[1] ?? ''}`),
  )
  expect(commands.length).toBeGreaterThan(100)
  expect(commands.filter((one) => /\bWebviewWindow\b/.test(one))).toEqual([])
})
test('every app event a page waits for is one the native side sends', () => {
  const native = rust.map((one) => one.text).join('\n')
  const page = rust.find((one) => one.name.endsWith('web_page_ui.rs'))?.text ?? ''
  const kinds = /KINDS: \[&str; \d+\] = \[([^\]]*)\]/.exec(page)?.[1] ?? ''
  const asks = [...kinds.matchAll(/"(\w+)"/g)].flatMap(([, kind]) => [
    `orden://web-${kind}`,
    `orden://web-${kind}-gone`,
  ])
  expect(asks.length).toBeGreaterThan(0)
  const heard = walk(SOURCE, code).flatMap((path) =>
    [
      ...readFileSync(path, 'utf8').matchAll(
        /\b(?:listen|hearHere|once)(?:<[^>]*>)?\(\s*['"`](orden:\/\/[a-z0-9-]+)['"`]/g,
      ),
    ].map((one) => one[1] ?? ''),
  )
  expect(heard.length).toBeGreaterThan(10)
  expect(heard.filter((name) => !native.includes(name) && !asks.includes(name))).toEqual([])
})
test('no Mac build reaches the keychain, whose question would stop Orden at its start', () => {
  const asking = tables.filter((one) => /^keyring\s*=/m.test(one.table)).map((one) => one.header)
  expect(asking).toEqual([
    `[target.'cfg(any(target_os = "windows", target_os = "linux"))'.dependencies]`,
    `[target.'cfg(target_os = "ios")'.dependencies]`,
  ])
  expect(rust.filter((one) => /\bkeyring::/.test(one.text)).map((one) => one.name)).toEqual([
    'crates/secrets/src/secrets.rs',
  ])
  const native = /\bSecItem[A-Z]|\bSecKeychain|security_framework::(?:passwords|item|os::macos::keychain)/
  expect(rust.filter((one) => native.test(one.text)).map((one) => one.name)).toEqual([])
  const all = rust.map((one) => one.text).join('\n')
  expect(all).toMatch(/if cfg!\(target_os = "macos"\) \{\s*engine = engine\.secret_storage\(SecretStorage::Mock\)/)
  expect(all).toMatch(
    /#\[cfg\(target_os = "macos"\)\]\s*const CODEX_CONFIG: &str = "cli_auth_credentials_store = \\"file/,
  )
})
test('the testing feature of a crate, which sets its clock ahead, is asked for by dev-dependencies alone', () => {
  const asking = tables.filter((one) => /["/]testing"/.test(one.table))
  expect(asking.length).toBeGreaterThan(0)
  expect(asking.filter((one) => one.header !== '[dev-dependencies]').map((one) => one.name)).toEqual([])
})
