import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { checked, updates } from '../../../scripts/updater-sign.mjs'

const SCRIPT = join(import.meta.dirname, '../../../scripts/updater-sign.mjs')
const STAND_IN =
  'dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEE3RkE4MEY0RTAyMUVGNjQKUldSazd5SGc5SUQ2cDhPcmJvZUxZSDl4U2RaV041U1lLbUlhd3BNQ0R0YkpGTnZOa1dGK04xdGYK'
const SIGNATURE =
  'dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVSazd5SGc5SUQ2cDE1OFd6TDdhV21TTXkvYU9lSmRrWHVVNkJHeHFYOXJsN3Q2L2kydTRVeUh0d2FrYzNSUlFXK1owRjQ0by9Sa1NpSHJoa3VTV09oVktFNExVSDN4dFFBPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk3NzUzNTI5CWZpbGU6T3JkZW5fMS4yLjNfYW1kNjQuQXBwSW1hZ2UJdmVyc2lvbjoxLjIuMwplbTF6MzZaRzNQdTVLSFN3ZFlMZERDMFJMR1dERk5YQVZ3VzBUaDJEVUdaQld5YjZwS1M4ZVZoREMwS0NEamlpWU55Nk0xZHVMeDdiTWEvZnRxQ0VDQT09Cg=='
const TRUSTED = (
  JSON.parse(readFileSync(join(import.meta.dirname, '../src-tauri/tauri.conf.json'), 'utf8')) as {
    plugins: { updater: { pubkey: string } }
  }
).plugins.updater.pubkey

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})
function bundle(): string {
  const dir = mkdtempSync(join(tmpdir(), 'updater-sign-'))
  dirs.push(dir)
  return dir
}
function update(name: string, bytes: string, dir = bundle()): string {
  writeFileSync(join(dir, name), bytes)
  return join(dir, name)
}
function run(...args: string[]): { status: number | null; said: string } {
  const env = { ...process.env, TAURI_SIGNING_PRIVATE_KEY: '' }
  const done = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env })
  return { status: done.status, said: done.stdout + done.stderr }
}

test('an update signature holds only for the key it was made with, over its own bytes, file name, version and trusted comment (lxorb/orden-issues#2310)', () => {
  const file = update('Orden_1.2.3_amd64.AppImage', 'Orden update\n')
  expect(checked(SIGNATURE, file, '1.2.3', STAND_IN)).toEqual([])
  expect(checked(SIGNATURE, file, '1.2.3', TRUSTED)).toContain('it is signed by another key')
  expect(checked(SIGNATURE, file, '1.2.4', STAND_IN)).toEqual(['it names another version than 1.2.4'])
  expect(checked(SIGNATURE, update('Orden_1.2.3_amd64.AppImage', 'Orden updatE\n'), '1.2.3', STAND_IN)).toEqual([
    'its signature does not hold',
  ])
  expect(checked(SIGNATURE, update('Orden_1.2.3_aarch64.AppImage', 'Orden update\n'), '1.2.3', STAND_IN)).toEqual([
    'it names another file than Orden_1.2.3_aarch64.AppImage',
  ])
  const later = Buffer.from(
    Buffer.from(SIGNATURE, 'base64').toString('utf8').replace('timestamp:1797753529', 'timestamp:1797753530'),
  ).toString('base64')
  expect(checked(later, file, '1.2.3', STAND_IN)).toEqual(['its trusted comment is not the one signed'])
})

test('the updates to sign are the plain files the build signed, found without following a link, and a linked signature is refused', () => {
  const dir = bundle()
  mkdirSync(join(dir, 'appimage'))
  update('Orden.AppImage', 'x', join(dir, 'appimage'))
  update('Orden.AppImage.sig', 's', join(dir, 'appimage'))
  update('Orden.dmg', 'x', dir)
  symlinkSync('.', join(dir, 'appimage', 'loop'))
  const outside = bundle()
  update('elsewhere.deb', 'x', outside)
  update('elsewhere.deb.sig', 's', outside)
  symlinkSync(outside, join(dir, 'outside'))
  expect(updates(dir)).toEqual([join(dir, 'appimage', 'Orden.AppImage')])
  symlinkSync(join(outside, 'elsewhere.deb.sig'), join(dir, 'Orden.rpm.sig'))
  update('Orden.rpm', 'x', dir)
  expect(() => {
    updates(dir)
  }).toThrow(/not a plain file: .*Orden\.rpm\.sig/)
})

test('only the kinds of update Orden ships are signed, at most one of each kind in each artifact', () => {
  const dir = bundle()
  for (const label of ['orden-linux-x64', 'orden-linux-arm64']) {
    mkdirSync(join(dir, label))
    update('Orden.AppImage', 'x', join(dir, label))
    update('Orden.AppImage.sig', 's', join(dir, label))
  }
  expect(updates(dir)).toHaveLength(2)
  update('Orden-2.AppImage', 'x', join(dir, 'orden-linux-x64'))
  update('Orden-2.AppImage.sig', 's', join(dir, 'orden-linux-x64'))
  expect(() => {
    updates(dir)
  }).toThrow(/more than one update of a kind in one artifact/)
  const other = bundle()
  update('Orden.dmg', 'x', other)
  update('Orden.dmg.sig', 's', other)
  expect(() => {
    updates(other)
  }).toThrow(/not an update Orden ships: .*Orden\.dmg$/)
})

test('the signer the sign job installs is the Tauri CLI the build pins, from a lock that names its checksum', () => {
  const pin = /^tauri = \{ version = "=([^"]+)"/m.exec(
    readFileSync(join(import.meta.dirname, '../src-tauri/linux/Cargo.toml'), 'utf8'),
  )?.[1]
  const signer = join(import.meta.dirname, '../../../scripts/signer')
  const wanted = (
    JSON.parse(readFileSync(join(signer, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>
    }
  ).dependencies
  const lock = (
    JSON.parse(readFileSync(join(signer, 'package-lock.json'), 'utf8')) as {
      packages: Record<string, { version?: string; integrity?: string }>
    }
  ).packages
  expect(pin).toBeTruthy()
  expect(wanted).toEqual({ '@tauri-apps/cli': pin })
  for (const name of ['@tauri-apps/cli', '@tauri-apps/cli-linux-x64-gnu']) {
    expect(lock[`node_modules/${name}`]?.version, name).toBe(pin)
    expect(lock[`node_modules/${name}`]?.integrity, name).toMatch(/^sha512-/)
  }
})

test('signing without a key, a signature from another key and a bundle with nothing signed each fail the step', () => {
  const signed = bundle()
  update('Orden_1.2.3_amd64.AppImage', 'Orden update\n', signed)
  update('Orden_1.2.3_amd64.AppImage.sig', SIGNATURE, signed)
  expect(run('sign', signed, '1.2.3')).toEqual({ status: 1, said: 'no TAURI_SIGNING_PRIVATE_KEY to sign with\n' })
  const other = run('check', signed, '1.2.3')
  expect(other.status).toBe(1)
  expect(other.said).toContain('Orden_1.2.3_amd64.AppImage.sig: it is signed by another key')
  const empty = bundle()
  update('Orden.dmg', 'x', empty)
  expect(run('check', empty, '1.2.3')).toEqual({
    status: 1,
    said: `${empty} holds no update the build marked for signing\n`,
  })
})
