import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CORE_FLAGS, CORE_PREFIXES, heardLaunch, LINK_FLAG, launchOf, split } from '../src/launch'
import { X11 } from '../src/names'

const TAURI = join(import.meta.dirname, '..', '..', 'desktop', 'src-tauri')
const read = (path: string): string => readFileSync(join(TAURI, path), 'utf8')
describe('the launch arguments', () => {
  it('are every flag the core reads and nothing it does not', () => {
    const constants = [read('crates/base/src/handed.rs'), read('src/launch.rs')].flatMap((text) =>
      [...text.matchAll(/^pub const \w+_FLAG: &str = "(--[^"]+)";$/gm)].map(([, flag = '']) => flag),
    )
    const hotkeys = /fn flag\(self\)[\s\S]*?\n {4}\}/.exec(read('src/hotkeys.rs'))?.[0] ?? ''
    const pressed = [...hotkeys.matchAll(/=> "(--[^"]+)"/g)].map(([, flag = '']) => flag)
    expect([...constants, ...pressed].sort()).toEqual([...CORE_FLAGS, ...CORE_PREFIXES, LINK_FLAG].sort())
  })
  it('keep the switches of Electron and Chromium for the shell and hand the rest to the core', () => {
    const link = 'orden://open?path=Idea.md'
    expect(split(['electron', '.', '--remote-debugging-port=0', '--no-sandbox', link], true)).toEqual({
      shell: ['.', '--remote-debugging-port=0', '--no-sandbox'],
      core: [link],
    })
    expect(split(['electron', '--no-sandbox', 'app', link], true)).toEqual({
      shell: ['--no-sandbox', 'app'],
      core: [link],
    })
    expect(
      split(['Orden', '--quick-add', '--enable-logging', '/home/me/a.pdf', '--activation-token=t'], false),
    ).toEqual({ shell: ['--enable-logging'], core: ['--quick-add', '/home/me/a.pdf', '--activation-token=t'] })
    expect(split(['Orden.exe', '--no-sandbox', '--url', 'https://example.com/?a=1', '--x'], false)).toEqual({
      shell: ['--no-sandbox'],
      core: ['--url', 'https://example.com/?a=1', '--x'],
    })
  })
  it('keep the X11 switch of the Linux launcher with the shell, so a restart from the app starts on X11 again', () => {
    expect(split(['/opt/orden/electron', X11, '--no-sandbox', 'orden://search'], false)).toEqual({
      shell: [X11, '--no-sandbox'],
      core: ['orden://search'],
    })
  })
  it('of a second launch travel with its folder and the token it was given', () => {
    const argv = ['/opt/orden', '--no-sandbox', 'orden://search']
    expect(launchOf(argv, false, {}, '/home/me')).toEqual({ argv: ['/opt/orden', 'orden://search'], cwd: '/home/me' })
    expect(launchOf(argv, false, { XDG_ACTIVATION_TOKEN: 'abc' }, '/home/me').argv).toEqual([
      '/opt/orden',
      'orden://search',
      '--activation-token=abc',
    ])
    const told = { argv: ['/opt/orden', 'orden://search'], cwd: '/home/me' }
    expect(heardLaunch(told, ['ignored'], '/elsewhere', false)).toEqual(told)
  })
  it('of a second launch that said nothing are read from its command line', () => {
    const argv = ['/opt/orden', '--allow-file-access-from-files', '/home/me/a.pdf']
    for (const data of [null, {}, { argv: [1], cwd: '/' }, { argv: ['/opt/orden'] }])
      expect(heardLaunch(data, argv, '/home/me', false)).toEqual({
        argv: ['/opt/orden', '/home/me/a.pdf'],
        cwd: '/home/me',
      })
  })
})
describe('the core', () => {
  it('starts before Chromium has a process whose handles it could inherit', () => {
    const main = readFileSync(join(import.meta.dirname, '..', 'src', 'main.ts'), 'utf8')
    const core = readFileSync(join(import.meta.dirname, '..', 'src', 'core.ts'), 'utf8')
    const begin = main.slice(main.indexOf('async function begin()'))
    expect(begin.indexOf('core.start(')).toBeGreaterThan(0)
    expect(begin.indexOf('core.start(')).toBeLessThan(begin.indexOf('await '))
    const start = core.slice(core.indexOf('  start('), core.indexOf('  end()'))
    expect(start).toContain('spawn(program')
    expect(start).not.toMatch(/await|then\(/)
  })
})
