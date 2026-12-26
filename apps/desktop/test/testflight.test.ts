import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { builtApps, readPlist } from '../../../scripts/ios-app.mjs'
import { ROOT } from './files'

const read = (path: string) => readFileSync(join(ROOT, path), 'utf8')
const workflow = read('.github/workflows/testflight.yml')
const step = (name: string) => {
  const from = workflow.indexOf(`- name: ${name}\n`)
  expect(from, name).toBeGreaterThan(-1)
  return workflow.slice(from).split(/\n(?= {6}- )/)[0] ?? ''
}
const script = (name: string) => (step(name).split(/ {8}run: \|\n/)[1] ?? '').replace(/^ {10}/gm, '')

describe('a build sent to TestFlight', () => {
  test('is one of the apps that have an overlay', () => {
    const offered = /options: \[([^\]]*)\]/.exec(workflow)?.[1]?.split(', ')
    expect(offered).toEqual(builtApps().filter((app) => app !== 'orden'))
  })
  test('comes from unstable or a release tag alone', () => {
    const guard = /^ {4}if: (.*)$/m.exec(workflow)?.[1]
    expect(guard).toBe("${{ github.ref == 'refs/heads/unstable' || startsWith(github.ref, 'refs/tags/v') }}")
  })
  test('is signed, then checked, and only then sent', () => {
    const order = [
      'Build and sign the app',
      'What was signed is this app, with its privacy manifest',
      'Send it to TestFlight',
    ]
    const at = order.map((name) => workflow.indexOf(`- name: ${name}\n`))
    expect(at).not.toContain(-1)
    expect(at).toEqual([...at].sort((a, b) => a - b))
  })
  test('gives a reason for each kind of system call it declares', () => {
    const plist = readPlist(read('apps/desktop/src-tauri/PrivacyInfo.xcprivacy'))
    expect(plist.NSPrivacyAccessedAPITypes.length).toBeGreaterThan(0)
    for (const one of plist.NSPrivacyAccessedAPITypes) {
      expect(one.NSPrivacyAccessedAPIType).toMatch(/^NSPrivacyAccessedAPICategory\w+$/)
      expect(one.NSPrivacyAccessedAPITypeReasons).not.toEqual([])
    }
  })
  test('is not started while a secret is missing, and says which', () => {
    const all = { APPLE_DEVELOPMENT_TEAM: 'a', APPLE_API_ISSUER: 'b', APPLE_API_KEY: 'c', APPLE_API_PRIVATE_KEY: 'd' }
    const run = (env: Record<string, string>) =>
      spawnSync('bash', ['-e', '-c', script('Every secret the signing needs is set')], {
        encoding: 'utf8',
        env: { PATH: process.env.PATH, ...env },
      })
    expect(run(all).status).toBe(0)
    for (const name of Object.keys(all)) {
      const ran = run({ ...all, [name]: '' })
      expect(ran.status).toBe(1)
      expect(ran.stdout).toBe(`::error::${name} is not set\n`)
    }
  })
})
