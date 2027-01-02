import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { releasedVersion, UNRELEASED_VERSION } from '@orden/sync-core'
import { describe, expect, test } from 'vitest'
import { ROOT } from './files'

const repo = (...parts: string[]) => readFileSync(join(ROOT, ...parts), 'utf8')
const flow = (name: string) => repo('.github', 'workflows', `${name}.yml`)
const tauri = (...parts: string[]) => repo('apps', 'desktop', 'src-tauri', ...parts)
const folder = (name: string) => mkdtempSync(join(tmpdir(), `orden-${name}-`))
const job = (text: string, name: string) =>
  new RegExp(`\\n {2}${name}:\\n([\\s\\S]*?)(?=\\n {2}[a-z-]+:\\n|$)`).exec(text)?.[1] ?? ''
const step = (text: string, name: string) =>
  new RegExp(`- name: ${name}\\n([\\s\\S]*?)(?=\\n {6}- |$)`).exec(text)?.[1] ?? ''
function script(text: string): string {
  const [, line = '', block = ''] = /run: (.*)\n?([\s\S]*)/.exec(text) ?? []
  return line === '|' ? block.replace(/^ {10}/gm, '') : line
}
function run(at: string, code: string, gh: string, env: Record<string, string>) {
  mkdirSync(join(at, 'bin'))
  const calls = join(at, 'calls')
  writeFileSync(calls, '')
  for (const [name, body] of [
    ['gh', `echo "$*" >> "${calls}"\n${gh}`],
    ['sleep', ''],
  ] as const) {
    writeFileSync(join(at, 'bin', name), `#!/bin/bash\n${body}\n`)
    chmodSync(join(at, 'bin', name), 0o755)
  }
  const path = `${join(at, 'bin')}:${process.env.PATH ?? ''}`
  const ran = spawnSync('bash', ['-e', '-c', code], {
    cwd: at,
    encoding: 'utf8',
    env: { ...process.env, PATH: path, ...env },
  })
  return { status: ran.status, said: ran.stdout + ran.stderr, calls: readFileSync(calls, 'utf8').trim().split('\n') }
}
const publish = job(flow('release'), 'publish')

describe.skipIf(process.platform === 'win32')('a release', () => {
  const FILES = ['Orden-1.0.0-linux-x64.AppImage', 'Orden-1.0.0-windows-x64-setup.exe', 'Orden-1.0.0-linux-x64.rpm']
  function upload(refuse: string, drop: string) {
    const at = folder('release')
    mkdirSync(join(at, 'artifacts'))
    for (const name of FILES) writeFileSync(join(at, 'artifacts', name), 'bytes')
    const url = 'https://github.com/o/r/releases/download/t'
    const platforms = Object.fromEntries(FILES.map((name) => [name, { url: `${url}/${name}` }]))
    writeFileSync(join(at, 'update.json'), JSON.stringify({ platforms }))
    writeFileSync(join(at, 'held'), '')
    const gh = `case "$1 $2" in
  "release upload")
    [ -n "$REFUSE" ] && [[ "$*" == *"$REFUSE"* ]] && exit 1
    name=$(basename "$4"); [ "$name" = "$DROP" ] || echo "$name" >> "${at}/held" ;;
  "release view") cat "${at}/held" ;;
esac`
    return run(at, script(step(publish, 'Upload the files')), gh, {
      TAG: 'v1.0.0',
      FILES: 'updates',
      REFUSE: refuse,
      DROP: drop,
    })
  }
  test('uploads its manifest last, and not at all when a file it names is refused or missing', () => {
    const whole = upload('', '')
    expect(whole.status, whole.said).toBe(0)
    expect(whole.calls.at(-1)).toContain('update.json latest.json')
    for (const broken of [
      upload('Orden-1.0.0-linux-x64.AppImage', ''),
      upload('', 'Orden-1.0.0-windows-x64-setup.exe'),
    ]) {
      expect(broken.status).not.toBe(0)
      expect(broken.calls.join()).not.toContain('latest.json')
    }
  })
  test('is published after its files, and handed on after that', () => {
    const places = ['Upload the files', 'Publish the release', 'Hand the release'].map((one) =>
      publish.indexOf(`- name: ${one}`),
    )
    expect(places[0]).toBeGreaterThan(0)
    expect(places).toEqual([...places].sort((a, b) => a - b))
  })
  test.each([
    ['the newest is the latest', 'v0.10.0', 'v0.9.0', true, ['release edit v0.10.0 --draft=false --latest']],
    ['the first is the latest', 'v1.0.0', '', true, ['release edit v1.0.0 --draft=false --latest']],
    [
      'an old tag does not take it back',
      'v0.19.1',
      'v0.20.0',
      true,
      ['release edit v0.19.1 --draft=false --latest=false'],
    ],
    ['one already out is left alone', 'v0.21.0', 'v0.21.0', false, []],
  ])('%s', (_, tag, latest, draft, edits) => {
    const gh = `case "$*" in
  *isDraft*) echo ${String(draft)} ;;
  *tagName*) ${latest ? `echo ${latest}` : 'echo "release not found" >&2; exit 1'} ;;
esac`
    const ran = run(folder('publish'), script(step(publish, 'Publish the release')), gh, { TAG: tag })
    expect(ran.status, ran.said).toBe(0)
    expect(ran.calls.filter((one) => one.startsWith('release edit'))).toEqual(edits)
  })
  describe('how old a copy may be that updates itself', () => {
    const FIRST = /^FIRST_WITH_OLDEST=(.+)$/m.exec(repo('scripts', 'build-version.sh'))?.[1] ?? ''
    const [, minor = 0, patch = 0] = FIRST.split('.').map(Number)
    function decided(ref: string, tags: string[]) {
      const at = folder('version')
      for (const args of [
        ['init', '-q'],
        ['commit', '-q', '--allow-empty', '-m', 'x'],
        ...tags.map((one) => ['tag', one]),
      ])
        spawnSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@x', ...args], { cwd: at })
      const ran = run(at, `bash "${join(ROOT, 'scripts', 'build-version.sh')}"`, '', {
        GITHUB_REF: ref,
        GITHUB_REF_NAME: ref.split('/').at(-1) ?? '',
        GITHUB_RUN_NUMBER: '7',
        GITHUB_OUTPUT: join(at, 'out'),
      })
      if (ran.status !== 0) return ran.said
      const said = new Map(
        readFileSync(join(at, 'out'), 'utf8')
          .split('\n')
          .map((line) => line.split('=') as [string, string]),
      )
      return ['version', 'oldest', 'step'].map((name) => said.get(name))
    }
    const later = `0.${minor + 4}.2`
    test('is one minor version back, and the old address keeps naming the first release that knows it', () => {
      const before = `0.${minor}.${patch - 1}`
      const back = `0.${minor - 1}.0`
      expect(decided('refs/heads/unstable', [`v${before}`])).toEqual([`${FIRST}-7`, back, ''])
      expect(decided(`refs/tags/v${FIRST}`, [`v${FIRST}`])).toEqual([FIRST, back, ''])
      const next = `0.${minor}.${patch + 1}-7`
      expect(decided('refs/heads/unstable', [`v${FIRST}`])).toEqual([next, back, `v${FIRST}`])
      expect(decided(`refs/tags/v${later}`, [`v${FIRST}`, `v${later}`])).toEqual([
        later,
        `0.${minor + 3}.0`,
        `v${FIRST}`,
      ])
    })
    test('is refused for a version 1, and for a release that makes another one the first that knows it', () => {
      expect(decided('refs/tags/v1.0.0', [`v${FIRST}`, 'v1.0.0'])).toContain('decide which versions')
      expect(decided(`refs/tags/v${later}`, [`v${later}`])).toContain(`v${FIRST} was never released`)
      expect(decided(`refs/tags/v0.${minor - 1}.9`, [])).toContain(`reads oldest before ${FIRST}`)
    })
    test('the old address gets the very file that first release wrote, and nothing that is not its own', () => {
      const wrote = (step_: string, held: string) => {
        const at = folder('step')
        writeFileSync(join(at, 'update.json'), '{"version":"new"}')
        const gh = `[ "$1 $2 $3" = "release download v${FIRST}" ] && printf '%s' '${held}' > latest.json`
        const ran = run(at, script(step(publish, 'What v0.24.0 and older read names one release for good')), gh, {
          STEP: step_,
        })
        return ran.status === 0 ? readFileSync(join(at, 'latest.json'), 'utf8') : null
      }
      const own = JSON.stringify({ version: FIRST, oldest: '0.1.0', platforms: {} })
      expect(wrote('', '')).toBe('{"version":"new"}')
      expect(wrote(`v${FIRST}`, own)).toBe(own)
      expect(wrote(`v${FIRST}`, JSON.stringify({ version: FIRST }))).toBe(null)
      expect(wrote(`v${FIRST}`, JSON.stringify({ version: later, oldest: '0.1.0' }))).toBe(null)
    })
    test.each([
      ['the file each channel has', 'update.json', '{"oldest":"0.1.0"}', true, ['stable.json', 'unstable.json']],
      ['nothing for a release from before it', 'x.deb', '{"version":"0.1.0"}', true, []],
      ['and stops at a release that lost it', 'x.deb', '{"oldest":"0.1.0"}', false, []],
      ['and stops at a release without either', 'x.deb', '', false, []],
    ])('our server is given %s', (_, held, latest, goes, given) => {
      const at = folder('gather')
      cpSync(join(ROOT, 'scripts', 'update-answer.sh'), join(at, 'scripts', 'update-answer.sh'))
      const gh = `case "$*" in
  *tagName*) echo v1.0.0 ;;
  "release view"*) echo ${held} ;;
  *update.json*) echo '{}' > "$7" ;;
  *) printf '%s' '${latest}' ;;
esac`
      const ran = run(at, 'bash scripts/update-answer.sh gather', gh, {})
      expect(ran.status === 0, ran.said).toBe(goes)
      expect(readdirSync(join(at, 'packaging/updates/dist/updates'))).toEqual(given)
    })
    test('is answered by our server after the files are up, by a job with that one secret', () => {
      const answer = job(flow('release'), 'answer')
      expect(answer).toMatch(/^ {4}needs: publish$/m)
      expect([...answer.matchAll(/secrets\.\w+|secrets: inherit/g)].map(([one]) => one)).toEqual([
        'secrets.CLOUDFLARE_API_TOKEN',
      ])
      const at = ['gather', 'deploy', 'check'].map((one) => answer.indexOf(`update-answer.sh ${one}`))
      expect(at).not.toContain(-1)
      expect(at).toEqual([...at].sort((a, b) => a - b))
    })
  })
})
describe.skipIf(process.platform === 'win32')("the last build's files on edge", () => {
  const mobile = flow('publish-mobile')
  const HELD = [
    'Orden-1.0.1-1-linux-x64.deb',
    'Orden-1.0.1-0-linux-x64.deb',
    'latest.json',
    'update.json',
    'Orden-1.0.1-7-android.apk',
    'Orden-1.0.1-6-android.apk',
    'Orden-1.0.1-7-ios-simulator.app.zip',
    'Orden-1.0.1-6-ios-simulator.app.zip',
  ]
  function prune(from: string, into: string, built: string, stuck = '', failFirst = '') {
    const at = folder('prune')
    for (const one of ['scripts', 'artifacts', 'installers', 'uploads']) mkdirSync(join(at, one))
    writeFileSync(join(at, 'scripts', 'prune-edge.sh'), repo('scripts', 'prune-edge.sh'))
    writeFileSync(join(at, into, built), 'bytes')
    writeFileSync(join(at, 'held'), `${HELD.join('\n')}\n`)
    const gh = `case "$1 $2" in
  "release view") cat "${at}/held" ;;
  "release delete-asset")
    [ -n "$STUCK" ] && exit 1
    grep -vxF "$4" "${at}/held" > "${at}/next"; mv "${at}/next" "${at}/held"
    if [ -n "$FAIL_FIRST" ]; then echo 'HTTP 500' >&2; exit 1; fi ;;
esac`
    const env = { TAG: 'edge', STUCK: stuck, FAIL_FIRST: failFirst }
    const ran = run(at, script(step(from, "Take the last build's files off edge")), gh, env)
    return {
      ...ran,
      gone: ran.calls.filter((one) => one.startsWith('release delete-asset')).map((one) => one.split(' ')[3]),
    }
  }
  test.each([
    ['desktop', publish, 'artifacts', 'Orden-1.0.1-1-linux-x64.deb', 'Orden-1.0.1-0-linux-x64.deb'],
    ['Android', job(mobile, 'publish'), 'uploads', 'Orden-1.0.1-7-android.apk', 'Orden-1.0.1-6-android.apk'],
    [
      'iPhone',
      job(mobile, 'publish-ios'),
      'uploads',
      'Orden-1.0.1-7-ios-simulator.app.zip',
      'Orden-1.0.1-6-ios-simulator.app.zip',
    ],
  ])('the %s build takes off only its own old ones', (_, from, into, built, old) => {
    const ran = prune(from, into, built)
    expect(ran.status, ran.said).toBe(0)
    expect(ran.gone).toEqual([old])
  })
  test('one that went with a 500 is gone, and one that will not go fails the step after three tries', () => {
    expect(prune(publish, 'artifacts', 'Orden-1.0.1-1-linux-x64.deb', '', '1').status).toBe(0)
    const stuck = prune(publish, 'artifacts', 'Orden-1.0.1-1-linux-x64.deb', '1')
    expect(stuck.status).not.toBe(0)
    expect(stuck.gone).toHaveLength(3)
  })
})
describe('what a build is called', () => {
  test('a build no release named has the version usage data never counts', () => {
    expect((JSON.parse(tauri('tauri.conf.json')) as { version: string }).version).toBe(UNRELEASED_VERSION)
    expect(releasedVersion(UNRELEASED_VERSION)).toBe(false)
  })
  test('the updater finds every Linux package by its architecture and kind', () => {
    const at = folder('manifest')
    for (const arch of ['x64', 'arm64']) {
      mkdirSync(join(at, `orden-linux-${arch}`))
      for (const kind of ['AppImage', 'deb', 'rpm'])
        writeFileSync(join(at, `orden-linux-${arch}`, `Orden-1.0.0-linux-${arch}.${kind}.sig`), `sig ${arch} ${kind}`)
    }
    const ran = spawnSync('node', [join(ROOT, 'scripts', 'update-manifest.mjs'), 'updates', '1.0.0', '0.9.0', at], {
      encoding: 'utf8',
    })
    expect(ran.status, ran.stderr).toBe(0)
    const { oldest, platforms } = JSON.parse(ran.stdout) as {
      oldest: string
      platforms: Record<string, { url: string; signature: string }>
    }
    expect(oldest).toBe('0.9.0')
    for (const [key, arch, kind] of [
      ['linux-x86_64', 'x64', 'AppImage'],
      ['linux-x86_64-deb', 'x64', 'deb'],
      ['linux-aarch64-rpm', 'arm64', 'rpm'],
    ] as const)
      expect(platforms[key], key).toMatchObject({
        url: `https://github.com/lxorb/orden/releases/download/updates/Orden-1.0.0-linux-${arch}.${kind}`,
        signature: `sig ${arch} ${kind}`,
      })
  })
  test('a bundle and its signature take the name people download', () => {
    const at = folder('assets')
    mkdirSync(join(at, 'orden-linux-x64'))
    for (const end of ['deb', 'deb.sig'])
      writeFileSync(join(at, 'orden-linux-x64', `Orden_1.0.0_amd64.${end}`), 'bytes')
    const ran = spawnSync('node', [join(ROOT, 'scripts', 'name-assets.mjs'), at, 'v1.0.0'], { encoding: 'utf8' })
    expect(ran.status, ran.stderr).toBe(0)
    expect(readdirSync(join(at, 'orden-linux-x64')).sort()).toEqual([
      'Orden-1.0.0-linux-x64.deb',
      'Orden-1.0.0-linux-x64.deb.sig',
    ])
  })
})
describe.skipIf(process.platform === 'win32')('what a build is made with', () => {
  test('the engine is the one pinned, for the crate it is built with', () => {
    const at = folder('engine')
    const crate = join(at, 'apps', 'desktop', 'src-tauri', 'linux')
    for (const one of [join(at, 'scripts'), join(at, 'packaging'), crate]) mkdirSync(one, { recursive: true })
    cpSync(join(ROOT, 'scripts', 'linux-cef.sh'), join(at, 'scripts', 'linux-cef.sh'))
    writeFileSync(join(crate, 'Cargo.lock'), 'name = "cef"\nversion = "156.7.0+156.0.31"\n')
    const ours = 'cef_surface_embed_allow cef_surface_embed_id'
    const packed = (version: string, said: string) => {
      const name = `cef_binary_${version}+gabc+chromium-1.2_macosarm64_minimal`
      for (const one of ['Release', 'include', 'cmake', 'libcef_dll'])
        mkdirSync(join(at, name, one), { recursive: true })
      for (const one of ['CMakeLists.txt', 'CREDITS.html', 'Release/engine']) writeFileSync(join(at, name, one), said)
      spawnSync('tar', ['-cjf', `${name}.tar.bz2`, name], { cwd: at })
      return join(at, `${name}.tar.bz2`)
    }
    const laid = (archive: string, sum = createHash('sha256').update(readFileSync(archive)).digest('hex')) => {
      writeFileSync(join(at, 'packaging', 'engine.sha256'), `${sum}  file://${archive}\n`)
      const asked = [join(at, 'scripts', 'linux-cef.sh'), 'cef', 'aarch64-apple-darwin', join(at, 'engine')]
      return spawnSync('bash', asked, { encoding: 'utf8' }).status
    }
    const engine = (name: string) => readFileSync(join(at, 'engine', name), 'utf8')
    expect(laid(packed('156.0.35', ours))).toBe(0)
    expect(JSON.parse(engine('archive.json'))).toMatchObject({ name: expect.stringContaining('cef_binary_156.0.31+') })
    expect(laid(packed('156.0.35', `second ${ours}`))).toBe(0)
    expect(engine('engine')).toMatch(/^second/)
    expect(laid(packed('156.0.36', `third ${ours}`), '0'.repeat(64))).toBe(1)
    expect(laid(packed('160.0.1', `fourth ${ours}`))).toBe(1)
    expect(laid(packed('156.0.37', 'cef_surface_embed_allow'))).toBe(1)
    expect(engine('engine')).toMatch(/^second/)
  })
  test('a Mac build without its dark icon or our own helper fails', () => {
    const built = (car: string, plist: string, helper: string, ...asked: string[]) => {
      const at = folder('mac')
      const crate = join(at, 'apps', 'desktop', 'src-tauri')
      for (const one of [join(at, 'scripts'), join(at, 'bin'), join(crate, 'linux'), join(crate, 'target')])
        mkdirSync(one, { recursive: true })
      cpSync(join(ROOT, 'scripts', 'linux-cef.sh'), join(at, 'scripts', 'linux-cef.sh'))
      for (const one of [crate, join(crate, 'linux')]) {
        writeFileSync(join(one, 'Cargo.toml'), 'tauri = { version = "=3.0.0" }\n')
        writeFileSync(join(one, 'Cargo.lock'), '')
      }
      const app = 'src-tauri/target/release/bundle/macos/Orden.app/Contents'
      const helpers = `"${app}/Frameworks/Orden Helper (Renderer).app/Contents/MacOS"`
      for (const [name, body] of [
        ['uname', 'echo Darwin'],
        [
          'npx',
          `mkdir -p ${app}/Resources ${helpers}; echo '${helper}' >${helpers}/helper; printf '${car}' >${app}/Resources/Assets.car; echo '${plist}' >${app}/Info.plist`,
        ],
      ] as const) {
        writeFileSync(join(at, 'bin', name), `#!/bin/sh\n${body}\n`)
        chmodSync(join(at, 'bin', name), 0o755)
      }
      const env = { ...process.env, PATH: `${join(at, 'bin')}:${process.env.PATH ?? ''}` }
      return spawnSync('bash', [join(at, 'scripts', 'linux-cef.sh'), 'tauri', 'build', ...asked], {
        timeout: 20_000,
        env,
      }).status
    }
    const ours = 'tauri-runtime-cef/src/runtime.rs'
    expect(built('car', '<key>CFBundleIconName</key>', ours)).toBe(0)
    expect(built('', '<key>CFBundleIconName</key>', ours)).toBe(1)
    expect(built('car', '<key>CFBundleIconFile</key>', ours)).toBe(1)
    expect(built('car', '<key>CFBundleIconName</key>', '')).toBe(1)
    expect(built('', '', '', '--no-bundle')).toBe(0)
  })
})
describe('the workflows', () => {
  const names = readdirSync(join(ROOT, '.github', 'workflows')).filter((name) => name.endsWith('.yml'))
  const lines = names.flatMap((name) =>
    repo('.github', 'workflows', name)
      .split(/\r?\n/)
      .filter((line) => !/^\s*#/.test(line))
      .map((line) => `${name}: ${line.trim()}`),
  )
  test('run no package they fetch while running, and end the app only through stop-app.sh', () => {
    expect(lines.filter((line) => /\b(?:npx|pnpm dlx|npm exec|yarn dlx|uvx|pipx run|pkill)\b/.test(line))).toEqual([])
  })
  test('give every job of a check a time limit', () => {
    const jobsOf = (text: string): string[] =>
      text
        .slice(text.indexOf('\njobs:\n'))
        .split(/\n(?= {2}[\w-]+:\n)/)
        .slice(1)
        .flatMap((one) => {
          const called = /^ {4}uses: \.\/\.github\/workflows\/([\w-]+)\.yml$/m.exec(one)?.[1]
          return called ? jobsOf(flow(called)) : [one]
        })
    const jobs = jobsOf(flow('check'))
    expect(jobs.length).toBeGreaterThan(5)
    expect(
      jobs.filter((one) => !/^ {4}timeout-minutes: \d+$/m.test(one)).map((one) => one.trim().split(':')[0]),
    ).toEqual([])
  })
  test('write a release from three jobs only, and publish from unstable or a tag alone', () => {
    const release = flow('release')
    const writing = [...release.matchAll(/\n {2}([a-z-]+):\n[\s\S]*?(?=\n {2}[a-z-]+:\n|$)/g)]
      .filter((one) => /contents: write|gh release/.test(one[0]))
      .map((one) => one[1])
    expect(writing).toEqual(['draft', 'publish', 'nix-edge'])
    const guard = /^ {4}if: (.*)$/m.exec(publish)?.[1] ?? ''
    expect(guard).toContain("github.ref == 'refs/heads/unstable'")
    expect(guard).toContain("startsWith(github.ref, 'refs/tags/v')")
    expect(guard).not.toContain('refs/heads/main')
    expect(flow('publish-mobile')).not.toMatch(/gh release (?:create|delete) |--draft/)
  })
  test.skipIf(process.platform === 'win32')('a check asked for the Rust of any desktop lints the phones too', () => {
    const check = flow('check')
    const plan = check.slice(check.indexOf('\n      - id: plan\n')).split(/\n(?= {2}[\w-]+:\n)/)[0] ?? ''
    const code = (plan.split(/^ {8}run: \|\n/m)[1] ?? '').replace(/^ {10}/gm, '')
    const planned = (asked: string) => {
      const out = join(folder('plan'), 'out')
      writeFileSync(out, '')
      const ALL = /^ {10}ALL: (.+)$/m.exec(plan)?.[1] ?? ''
      const env = {
        PATH: process.env.PATH,
        GITHUB_EVENT_NAME: 'workflow_dispatch',
        ASKED: asked,
        ALL,
        GITHUB_OUTPUT: out,
      }
      const ran = spawnSync('bash', ['-c', code], { encoding: 'utf8', timeout: 5000, env })
      expect(ran.status, ran.stdout + ran.stderr).toBe(0)
      return /^jobs=(.*)$/m.exec(readFileSync(out, 'utf8'))?.[1] ?? ''
    }
    for (const asked of ['rust-linux', 'rust-windows', 'rust-macos', 'test\trust-linux', 'all'])
      expect(planned(asked).match(/ mobile-clippy /g), asked).toHaveLength(1)
    expect(planned('test lint walks smoke')).not.toContain('mobile-clippy')
  })
})
describe('what Orden claims to open', () => {
  test('is a PDF, on Linux also HTML and on a Mac plain text, each only offered', () => {
    for (const config of ['tauri.conf.json', 'tauri.macos.conf.json'])
      expect(tauri(config), config).not.toContain('fileAssociations')
    const types = /<key>CFBundleDocumentTypes<\/key>[\s\S]*?\n\t<\/array>/.exec(tauri('Info.plist'))?.[0] ?? ''
    expect(
      [...types.matchAll(/<string>([^<]*)<\/string>/g)]
        .map((one) => one[1])
        .filter((one) => /^(Owner|Default|Alternate|(com|public)\..*)$/.test(one ?? '')),
    ).toEqual(['Alternate', 'com.adobe.pdf', 'Alternate', 'public.plain-text'])
    const linux = JSON.parse(tauri('tauri.linux.conf.json')) as { bundle: { fileAssociations: unknown } }
    expect(linux.bundle.fileAssociations).toMatchObject([
      { ext: ['pdf'], rank: 'Alternate' },
      { ext: ['html', 'htm'], rank: 'Alternate' },
    ])
    const claims = tauri('installer.nsh')
      .split('\n')
      .filter((line) => /^\s*WriteRegStr/.test(line))
    expect(claims.length).toBeGreaterThan(0)
    expect(claims.filter((line) => /FileAssociations|Classes\\\.\w+" /.test(line))).toEqual([])
    for (const part of ['browser.wxs', 'pdf.wxs']) expect(tauri('wix', part), part).not.toMatch(/<(ProgId|Extension)\b/)
    for (const [dir, name] of [
      ['flathub', 'so.orden.Orden.desktop'],
      ['nix', 'orden.desktop'],
      ['snap', 'snapcraft.yaml'],
    ] as const)
      expect(/MimeType=(.*)/.exec(repo('packaging', dir, name))?.[1], name).toBe(
        'x-scheme-handler/http;x-scheme-handler/https;application/pdf;text/html;',
      )
  })
})
describe('the package managers', () => {
  const packaging = (...parts: string[]) => repo('packaging', ...parts)
  test('apt and rpm are signed with the key the page and the docs give', () => {
    const [apt, rpm] = [flow('apt'), flow('rpm')].map((one) => /APT_KEY_FINGERPRINT: ([0-9A-F]{40})/.exec(one)?.[1])
    expect(apt).toHaveLength(40)
    expect(rpm).toBe(apt)
    const spaced = (apt?.match(/.{4}/g) ?? []).join(' ')
    expect(packaging('apt', 'README.md')).toContain(spaced)
    expect(packaging('apt', 'index.html')).toContain(spaced)
    expect(packaging('linux.md')).toContain(apt)
    for (const line of ['gpgcheck=1', 'repo_gpgcheck=1']) expect(packaging('rpm', 'orden.repo')).toContain(line)
  })
  test('a release moves every version and digest they pin, and the next one finds them again', () => {
    const at = folder('bump')
    const kinds = ['linux-x64.deb', 'linux-arm64.deb', 'windows-x64-setup.exe', 'windows-arm64-setup.exe']
    kinds.push('windows-x64.msi', 'windows-arm64.msi', 'macos-arm64.dmg', 'macos-x64.dmg')
    const hex = (version: string, kind: string) => createHash('sha256').update(`${version} ${kind}`).digest('hex')
    mkdirSync(join(at, 'scripts'))
    cpSync(join(ROOT, 'scripts', 'bump-packaging.mjs'), join(at, 'scripts', 'bump-packaging.mjs'))
    cpSync(join(ROOT, 'packaging'), join(at, 'packaging'), { recursive: true })
    writeFileSync(
      join(at, 'fetch.mjs'),
      'globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => JSON.parse(process.env.RELEASE) })\n',
    )
    const text = (path: string) => readFileSync(join(at, 'packaging', path), 'utf8')
    const [, current = '', major = '', minor = ''] =
      /release = \{[^}]*?\s*version = "((\d+)\.(\d+)\.\d+)";/.exec(text('nix/flake.nix')) ?? []
    let before = current
    for (const version of [`${major}.${String(Number(minor) + 1)}.0`, `${major}.${String(Number(minor) + 2)}.0`]) {
      const assets = kinds.map((kind) => ({ name: `Orden-${version}-${kind}`, digest: `sha256:${hex(version, kind)}` }))
      const ran = spawnSync(
        process.execPath,
        ['--import', join(at, 'fetch.mjs'), join(at, 'scripts', 'bump-packaging.mjs'), `v${version}`],
        {
          encoding: 'utf8',
          env: { ...process.env, RELEASE: JSON.stringify({ draft: false, prerelease: false, assets }) },
        },
      )
      expect([ran.status, ran.stderr], version).toEqual([0, ''])
      const sri = (kind: string) => `sha256-${Buffer.from(hex(version, kind), 'hex').toString('base64')}`
      for (const [path, ...pinned] of [
        ['nix/flake.nix', sri('linux-x64.deb'), sri('linux-arm64.deb')],
        [
          'snap/snapcraft.yaml',
          `source-checksum: sha256/${hex(version, 'linux-x64.deb')}`,
          `on arm64: sha256/${hex(version, 'linux-arm64.deb')}`,
        ],
        ['scoop/orden.json', hex(version, 'windows-x64-setup.exe'), hex(version, 'windows-arm64-setup.exe')],
        ['chocolatey/orden.nuspec'],
        ['chocolatey/nib.nuspec'],
        [
          'chocolatey/tools/chocolateyinstall.ps1',
          hex(version, 'windows-x64.msi').toUpperCase(),
          hex(version, 'windows-arm64.msi').toUpperCase(),
        ],
        ['homebrew/orden.rb', hex(version, 'macos-arm64.dmg'), hex(version, 'macos-x64.dmg')],
      ] as const) {
        expect(text(path), path).not.toContain(before)
        for (const one of [version, ...pinned]) expect(text(path), path).toContain(one)
      }
      before = version
    }
  })
  test('the edge build Nix installs is pinned for both architectures', () => {
    const pin = JSON.parse(packaging('nix', 'edge.json')) as { hashes: Record<string, string> }
    expect(Object.keys(pin.hashes).sort()).toEqual(['aarch64-linux', 'x86_64-linux'])
    for (const hash of Object.values(pin.hashes)) expect(hash).toMatch(/^sha256-[A-Za-z0-9+/]{43}=$/)
  })
})
