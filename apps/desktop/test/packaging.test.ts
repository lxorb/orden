import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { releasedVersion, UNRELEASED_VERSION } from '@orden/sync-core'
import { describe, expect, test } from 'vitest'

const HERE = fileURLToPath(new URL('../../..', import.meta.url))
const ROOT = join(HERE, 'packaging')
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), 'utf8')
const repo = (...parts: string[]) => readFileSync(join(HERE, ...parts), 'utf8')
describe('the snap', () => {
  const snap = read('snap', 'snapcraft.yaml')
  test('pins the bytes of the .deb it unpacks, per architecture', () => {
    const held = [...snap.matchAll(/on (amd64|arm64): sha256\/([0-9a-f]+)/g)]
    expect(held.map((one) => one[1])).toEqual(['amd64', 'arm64'])
    for (const [, arch, digest] of held) expect(digest, arch).toHaveLength(64)
  })
  test("checks the .deb with one line snapcraft reads, amd64's as committed", () => {
    const line = /^ *source-checksum: (.*)$/m.exec(snap)?.[1]
    const amd64 = /on amd64: (sha256\/[0-9a-f]{64})/.exec(snap)?.[1]
    expect(line).toBe(amd64)
    expect(snap).not.toMatch(/source-checksum:\s*\n\s*-/)
  })
  test('and names the same version in the URL as it publishes', () => {
    const version = /^version: '([^']+)'$/m.exec(snap)?.[1]
    expect(version).toMatch(/^\d+\.\d+\.\d+$/)
    const urls = [...snap.matchAll(/releases\/download\/v([^/]+)\/Orden-([^-]+)-linux-/g)]
    expect(urls).toHaveLength(2)
    for (const [, tag, named] of urls) {
      expect(tag).toBe(version)
      expect(named).toBe(version)
    }
  })
})
describe('the workflow that publishes it', () => {
  const workflow = readFileSync(
    join(fileURLToPath(new URL('../../..', import.meta.url)), '.github/workflows/snap.yml'),
    'utf8',
  )
  test('rewrites the digests beside the version and the URL', () => {
    expect(workflow).toContain('on amd64: sha256/$amd64')
    expect(workflow).toContain('on arm64: sha256/$arm64')
  })
  test('and refuses to build a snap when the release reports no digest', () => {
    expect(workflow).toContain('reports no sha256 for a linux .deb')
    expect(workflow).toContain('exit 1')
  })
})
describe('the version a build has before the release names it', () => {
  test('is the one usage data never counts', () => {
    const config = JSON.parse(repo('apps', 'desktop', 'src-tauri', 'tauri.conf.json')) as { version: string }
    expect(config.version).toBe(UNRELEASED_VERSION)
    expect(releasedVersion(config.version)).toBe(false)
  })
})
describe('the release', () => {
  const workflow = repo('.github', 'workflows', 'release.yml')
  const publishJob = () => /\n {2}publish:\n([\s\S]*?)(?=\n {2}[a-z-]+:\n|$)/.exec(workflow)?.[1] ?? ''
  const stepRun = (name: string) => {
    const step = new RegExp(`- name: ${name}\\n([\\s\\S]*?)(?=\\n {6}- |$)`).exec(publishJob())?.[1]
    const block = /run: \|\n([\s\S]*)/.exec(step ?? '')?.[1] ?? ''
    return block.replace(/^ {10}/gm, '')
  }
  function upload(gh: { refuse?: string; drop?: string }) {
    const at = mkdtempSync(join(tmpdir(), 'orden-release-'))
    mkdirSync(join(at, 'bin'))
    mkdirSync(join(at, 'artifacts'))
    const bundles = ['Orden-1.0.0-linux-x64.AppImage', 'Orden-1.0.0-windows-x64-setup.exe', 'Orden-1.0.0-linux-x64.rpm']
    for (const name of bundles) writeFileSync(join(at, 'artifacts', name), 'bytes')
    writeFileSync(
      join(at, 'latest.json'),
      JSON.stringify({
        platforms: Object.fromEntries(
          bundles.map((name) => [name, { url: `https://github.com/o/r/releases/download/t/${name}` }]),
        ),
      }),
    )
    const log = join(at, 'gh.log')
    const held = join(at, 'held')
    writeFileSync(held, '')
    writeFileSync(
      join(at, 'bin', 'gh'),
      `#!/bin/bash
echo "$*" >> "${log}"
case "$1 $2" in
  "release upload")
    if [ -n "$REFUSE" ] && [[ "$*" == *"$REFUSE"* ]]; then exit 1; fi
    name=$(basename "$4")
    if [ -z "$DROP" ] || [ "$name" != "$DROP" ]; then echo "$name" >> "${held}"; fi
    ;;
  "release view") cat "${held}" ;;
esac
`,
    )
    chmodSync(join(at, 'bin', 'gh'), 0o755)
    const ran = spawnSync('bash', ['-e', '-c', stepRun('Upload the files')], {
      cwd: at,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${join(at, 'bin')}:${process.env.PATH ?? ''}`,
        TAG: 'v1.0.0',
        FILES: 'updates',
        REFUSE: gh.refuse ?? '',
        DROP: gh.drop ?? '',
      },
    })
    return { status: ran.status, calls: readFileSync(log, 'utf8'), said: ran.stdout + ran.stderr }
  }
  describe.skipIf(process.platform === 'win32')('uploads', () => {
    test('a refused installer stops the step, before the manifest that names it', () => {
      const { status, calls } = upload({ refuse: 'updates artifacts/Orden-1.0.0-linux-x64.AppImage' })
      expect(status).not.toBe(0)
      expect(calls).not.toContain('latest.json')
    })
    test('a manifest naming a file the release does not hold is not uploaded', () => {
      const { status, calls, said } = upload({ drop: 'Orden-1.0.0-windows-x64-setup.exe' })
      expect(status).not.toBe(0)
      expect(calls).not.toContain('latest.json')
      expect(said).toContain('Orden-1.0.0-windows-x64-setup.exe')
    })
    test('with everything up, the manifest goes last', () => {
      const { status, calls } = upload({})
      expect(status).toBe(0)
      expect(calls.trim().split('\n').at(-1)).toContain('latest.json')
    })
  })
  describe.skipIf(process.platform === 'win32')("takes the last build's files off edge", () => {
    const mobile = repo('.github', 'workflows', 'publish-mobile.yml')
    const mobileJob = (name: string) =>
      new RegExp(`\\n {2}${name}:\\n([\\s\\S]*?)(?=\\n {2}[a-z-]+:\\n|$)`).exec(mobile)?.[1] ?? ''
    const mobileRun = (job = 'publish') => {
      const step = /- name: Take the last build's files off edge\n([\s\S]*?)(?=\n {6}- |$)/.exec(mobileJob(job))?.[1]
      return /run: (.*)/.exec(step ?? '')?.[1] ?? ''
    }
    function prune(gh: {
      failFirst?: boolean
      stuck?: boolean
      phone?: 'publish' | 'publish-ios'
      built?: string[]
      held?: string[]
    }) {
      const at = mkdtempSync(join(tmpdir(), 'orden-prune-'))
      mkdirSync(join(at, 'bin'))
      mkdirSync(join(at, 'scripts'))
      writeFileSync(join(at, 'scripts', 'prune-edge.sh'), repo('scripts', 'prune-edge.sh'))
      const into = gh.phone ? 'uploads' : 'artifacts'
      mkdirSync(join(at, 'artifacts'))
      mkdirSync(join(at, 'installers'))
      mkdirSync(join(at, 'uploads'), { recursive: true })
      for (const name of gh.built ?? ['Orden-1.0.1-1-linux-x64.rpm']) {
        writeFileSync(join(at, into, name), 'bytes')
      }
      const held = join(at, 'held')
      writeFileSync(
        held,
        `${(gh.held ?? ['Orden-1.0.1-1-linux-x64.rpm', 'Orden-1.0.1-0-linux-x64.rpm', 'latest.json']).join('\n')}\n`,
      )
      const tried = join(at, 'tried')
      writeFileSync(tried, '')
      writeFileSync(
        join(at, 'bin', 'gh'),
        `#!/bin/bash
case "$1 $2" in
  "release view") cat "${held}" ;;
  "release delete-asset")
    echo "$4" >> "${tried}"
    [ -n "$STUCK" ] && exit 1
    grep -vxF "$4" "${held}" > "${held}.next"; mv "${held}.next" "${held}"
    if [ -n "$FAIL_FIRST" ] && [ "$(wc -l < "${tried}")" = 1 ]; then echo 'HTTP 500' >&2; exit 1; fi
    ;;
esac
`,
      )
      chmodSync(join(at, 'bin', 'gh'), 0o755)
      writeFileSync(join(at, 'bin', 'sleep'), '#!/bin/sh\n')
      chmodSync(join(at, 'bin', 'sleep'), 0o755)
      const run = gh.phone ? mobileRun(gh.phone) : stepRun("Take the last build's files off edge")
      const ran = spawnSync('bash', ['-e', '-c', run], {
        cwd: at,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${join(at, 'bin')}:${process.env.PATH ?? ''}`,
          TAG: 'edge',
          FAIL_FIRST: gh.failFirst ? '1' : '',
          STUCK: gh.stuck ? '1' : '',
        },
      })
      return {
        status: ran.status,
        said: ran.stdout + ran.stderr,
        held: readFileSync(held, 'utf8'),
        tried: readFileSync(tried, 'utf8'),
      }
    }
    test('a 500 over a file that went is the file gone', () => {
      const { status, held, tried, said } = prune({ failFirst: true })
      expect(status, said).toBe(0)
      expect(held).not.toContain('Orden-1.0.1-0-linux-x64.rpm')
      expect(tried.trim().split('\n')).toEqual(['Orden-1.0.1-0-linux-x64.rpm'])
    })
    test('a file that will not go fails the step, after trying again', () => {
      const { status, tried } = prune({ stuck: true })
      expect(status).not.toBe(0)
      expect(tried.trim().split('\n')).toHaveLength(3)
    })
    const both = [
      'Orden-1.0.1-1-linux-x64.deb',
      'Orden-1.0.1-0-linux-x64.deb',
      'latest.json',
      'Orden-1.0.1-7-android.apk',
      'Orden-1.0.1-6-android.apk',
      'Orden-1.0.1-6-ios-simulator.app.zip',
    ]
    test("the desktop's build leaves the phones' files where they are", () => {
      const { status, tried, said } = prune({ built: ['Orden-1.0.1-1-linux-x64.deb'], held: both })
      expect(status, said).toBe(0)
      expect(tried.trim().split('\n')).toEqual(['Orden-1.0.1-0-linux-x64.deb'])
    })
    test("the Android build takes off only Android's old files, and the iPhone build only the iPhone's", () => {
      const android = prune({
        phone: 'publish',
        built: ['Orden-1.0.1-7-android.apk'],
        held: [...both, 'Orden-1.0.1-7-ios-simulator.app.zip'],
      })
      expect(android.status, android.said).toBe(0)
      expect(android.tried.trim().split('\n')).toEqual(['Orden-1.0.1-6-android.apk'])
      const ios = prune({
        phone: 'publish-ios',
        built: ['Orden-1.0.1-7-ios-simulator.app.zip'],
        held: [...both, 'Orden-1.0.1-7-ios-simulator.app.zip'],
      })
      expect(ios.status, ios.said).toBe(0)
      expect(ios.tried.trim().split('\n')).toEqual(['Orden-1.0.1-6-ios-simulator.app.zip'])
    })
    test('the APKs go up once Android is built and its gates did not fail, whatever the iPhone builds did', () => {
      const android = mobileJob('publish')
      expect(android).toContain('needs: [version, android, gates]')
      expect(android).toContain("needs.android.result == 'success'")
      expect(android).toContain(`contains(fromJSON('["success", "skipped"]'), needs.gates.result)`)
      expect(android).toContain("pattern: 'orden-*android'")
      expect(mobileJob('publish-ios')).toContain('needs: [version, ios]')
      expect(mobileJob('publish-ios')).toContain("pattern: 'orden-*ios'")
      for (const job of ['publish', 'publish-ios']) {
        const naming = /- name: Name the downloads for humans\n([\s\S]*?)(?=\n {6}- )/.exec(mobileJob(job))?.[1] ?? ''
        expect(naming, job).toMatch(/\*\)\n\s+continue/)
      }
    })
    test('the phones neither delete nor make a release, and roll on edge', () => {
      expect(mobile).not.toMatch(/gh release (delete|create) /)
      expect(mobileRun()).toContain('prune-edge.sh "$TAG" android')
      expect(mobileRun('publish-ios')).toContain('prune-edge.sh "$TAG" ios')
      for (const workflow of ['release.yml', 'publish-mobile.yml']) {
        expect(repo('.github', 'workflows', workflow), workflow).toContain('run: bash scripts/build-version.sh\n')
      }
      expect(repo('scripts', 'build-version.sh')).toContain('echo "tag=edge"')
    })
  })
  test('names every Linux package in the manifest, by its architecture and kind', () => {
    const at = mkdtempSync(join(tmpdir(), 'orden-manifest-'))
    for (const [arch, kinds] of [
      ['x64', ['AppImage', 'deb', 'rpm']],
      ['arm64', ['AppImage', 'deb', 'rpm']],
    ] as const) {
      mkdirSync(join(at, `orden-linux-${arch}`))
      for (const kind of kinds) {
        writeFileSync(join(at, `orden-linux-${arch}`, `Orden-1.0.0-linux-${arch}.${kind}.sig`), `sig ${arch} ${kind}`)
      }
    }
    const ran = spawnSync('node', [join(HERE, 'scripts', 'update-manifest.mjs'), 'updates', '1.0.0', at], {
      encoding: 'utf8',
    })
    expect(ran.status, ran.stderr).toBe(0)
    const platforms = (JSON.parse(ran.stdout) as { platforms: Record<string, { url: string; signature: string }> })
      .platforms
    for (const [key, file, signature] of [
      ['linux-x86_64', 'Orden-1.0.0-linux-x64.AppImage', 'sig x64 AppImage'],
      ['linux-x86_64-deb', 'Orden-1.0.0-linux-x64.deb', 'sig x64 deb'],
      ['linux-x86_64-rpm', 'Orden-1.0.0-linux-x64.rpm', 'sig x64 rpm'],
      ['linux-aarch64-deb', 'Orden-1.0.0-linux-arm64.deb', 'sig arm64 deb'],
      ['linux-aarch64-rpm', 'Orden-1.0.0-linux-arm64.rpm', 'sig arm64 rpm'],
    ] as const) {
      expect(platforms[key]?.url, key).toBe(`https://github.com/lxorb/orden/releases/download/updates/${file}`)
      expect(platforms[key]?.signature, key).toBe(signature)
    }
  })
  test('names the bundles of every artifact the build uploads Orden-', () => {
    const uploaded = [...workflow.matchAll(/name: ([\w-]+)-\$\{\{ matrix\.label \}\}$/gm)].map((one) => one[1])
    expect(uploaded.length).toBeGreaterThan(0)
    expect(new Set(uploaded)).toEqual(new Set(['orden']))
    expect(workflow).toContain("pattern: 'orden-*'")
    const at = mkdtempSync(join(tmpdir(), 'orden-assets-'))
    mkdirSync(join(at, 'orden-linux-x64'))
    writeFileSync(join(at, 'orden-linux-x64', 'Orden_1.0.0_amd64.deb'), 'bytes')
    writeFileSync(join(at, 'orden-linux-x64', 'Orden_1.0.0_amd64.deb.sig'), 'sig')
    const ran = spawnSync('node', [join(HERE, 'scripts', 'name-assets.mjs'), at, 'v1.0.0'], { encoding: 'utf8' })
    expect(ran.status, ran.stderr).toBe(0)
    expect(readdirSync(join(at, 'orden-linux-x64')).sort()).toEqual([
      'Orden-1.0.0-linux-x64.deb',
      'Orden-1.0.0-linux-x64.deb.sig',
    ])
  })
  describe.skipIf(process.platform === 'win32')('puts on the release the app downloads from', () => {
    test('the .deb and the .rpm beside the setups', () => {
      const { status, calls } = upload({})
      expect(status).toBe(0)
      expect(calls).toContain('release upload updates artifacts/Orden-1.0.0-linux-x64.rpm --clobber')
    })
  })
  test('the managers built from edge take its Orden- packages, one each', () => {
    const snap = repo('.github', 'workflows', 'snap.yml')
    expect(snap).toContain('select(.name | startswith("Orden-") and endswith($end))')
    for (const workflow of ['apt.yml', 'rpm.yml']) {
      const text = repo('.github', 'workflows', workflow)
      for (const found of text.matchAll(/--pattern '([^']+)'/g)) {
        expect(found[1], workflow).toMatch(/^Orden-/)
      }
    }
  })
  test('uploads the signatures of the .deb and the .rpm the build made', () => {
    for (const kind of ['deb', 'rpm']) {
      expect(workflow).toContain(`release/bundle/${kind}/*.sig`)
    }
  })
  describe('a tag', () => {
    const job = (workflowText: string, name: string) =>
      new RegExp(`\\n {2}${name}:\\n([\\s\\S]*?)(?=\\n {2}[a-z-]+:\\n|$)`).exec(workflowText)?.[1] ?? ''
    test('one job makes the draft, on a tag and before anything is built', () => {
      const draft = job(workflow, 'draft')
      expect(draft).toContain('--draft')
      expect(draft).toContain('gh release view "$TAG"')
      expect(draft).toContain("startsWith(github.ref, 'refs/tags/v')")
      expect(draft).toMatch(/needs: \[?version\]?/)
      expect(draft).toContain('NOTES: ${{ needs.version.outputs.notes }}')
      expect(draft).toContain('--notes "$NOTES"')
      expect(job(workflow, 'version')).toContain('node scripts/release-notes.mjs "$GITHUB_REF_NAME"')
      expect(job(workflow, 'version')).toContain('notes: ${{ steps.notes.outputs.notes }}')
      expect(job(workflow, 'publish')).not.toContain('gh release create "$TAG"')
      expect(job(workflow, 'publish')).toMatch(/needs: \[.*draft.*\]/)
      expect(job(workflow, 'publish')).toContain("needs.draft.result != 'failure'")
    })
    test('is out only once its manifest is up, and handed on only after', () => {
      const steps = ['Upload the files', 'Publish the release', 'Hand the release']
      const places = steps.map((name) => publishJob().indexOf(`- name: ${name}`))
      expect(places.every((at) => at >= 0)).toBe(true)
      expect(places).toEqual([...places].sort((a, b) => a - b))
      expect(stepRun('Publish the release')).toContain('--draft=false')
    })
    test('the phones wait for the draft, and neither make nor publish it', () => {
      const mobile = repo('.github', 'workflows', 'publish-mobile.yml')
      const waits = /- name: Wait for the release\n([\s\S]*?)(?=\n {6}- )/.exec(mobile)?.[1] ?? ''
      expect(waits).toContain('gh release view "$TAG"')
      expect(waits).toContain('exit 1')
      expect(waits).not.toContain('if:')
      expect(mobile).not.toContain('gh release create')
      expect(mobile).not.toContain('--draft')
    })
    function publish(tag: string, latest: string, draft: boolean) {
      const at = mkdtempSync(join(tmpdir(), 'orden-release-'))
      mkdirSync(join(at, 'bin'))
      const log = join(at, 'gh.log')
      writeFileSync(log, '')
      writeFileSync(
        join(at, 'bin', 'gh'),
        `#!/bin/bash
echo "$*" >> "${log}"
case "$*" in
  *isDraft*) echo ${draft} ;;
  *tagName*) ${latest ? `echo ${latest}` : 'echo "release not found" >&2; exit 1'} ;;
esac
`,
      )
      chmodSync(join(at, 'bin', 'gh'), 0o755)
      const ran = spawnSync('bash', ['-e', '-c', stepRun('Publish the release')], {
        cwd: at,
        encoding: 'utf8',
        env: { ...process.env, PATH: `${join(at, 'bin')}:${process.env.PATH ?? ''}`, TAG: tag },
      })
      expect(ran.status, ran.stderr).toBe(0)
      return readFileSync(log, 'utf8')
        .split('\n')
        .filter((one) => one.startsWith('release edit'))
    }
    describe.skipIf(process.platform === 'win32')('when it comes out', () => {
      test('the newest version is the latest', () => {
        expect(publish('v0.21.0', 'v0.20.0', true)).toEqual(['release edit v0.21.0 --draft=false --latest'])
        expect(publish('v0.10.0', 'v0.9.0', true)).toEqual(['release edit v0.10.0 --draft=false --latest'])
      })
      test('an old tag run again does not take the latest back', () => {
        expect(publish('v0.19.1', 'v0.20.0', true)).toEqual(['release edit v0.19.1 --draft=false --latest=false'])
      })
      test('the first release there is, is the latest', () => {
        expect(publish('v1.0.0', '', true)).toEqual(['release edit v1.0.0 --draft=false --latest'])
      })
      test('one already out is left as it is', () => {
        expect(publish('v0.21.0', 'v0.21.0', false)).toEqual([])
      })
    })
  })
  test('publishes only from unstable or a tag', () => {
    const job = /\n {2}publish:\n([\s\S]*?)(?=\n {2}[a-z-]+:\n|$)/.exec(workflow)?.[1] ?? ''
    const guard = /^ {4}if: (.*)$/m.exec(job)?.[1] ?? ''
    expect(guard).toContain("github.ref == 'refs/heads/unstable'")
    expect(guard).not.toContain("github.ref == 'refs/heads/main'")
    expect(guard).toContain("startsWith(github.ref, 'refs/tags/v')")
  })
  test('titles edge by its branch and names its installers Orden', () => {
    const job = /\n {2}publish:\n([\s\S]*?)(?=\n {2}[a-z-]+:\n|$)/.exec(workflow)?.[1] ?? ''
    const upload = /- name: Upload the files\n([\s\S]*?)(?=\n {6}- )/.exec(job)?.[1] ?? ''
    expect(job).not.toContain('main ·')
    expect(job).toContain('--title "$GITHUB_REF_NAME · $VERSION"')
    expect(upload).not.toContain('ROLLING')
    expect(upload).toContain('cp "$file" installers/')
  })
  test('and no other job writes', () => {
    const writing = [...workflow.matchAll(/\n {2}([a-z-]+):\n[\s\S]*?(?=\n {2}[a-z-]+:\n|$)/g)]
      .filter((one) => /contents: write|gh release/.test(one[0]))
      .map((one) => one[1])
    expect(writing).toEqual(['draft', 'publish', 'nix-edge'])
    expect(/\n {2}draft:\n([\s\S]*?)(?=\n {2}[a-z-]+:\n)/.exec(workflow)?.[1]).not.toContain('uses:')
    expect(/\n {2}nix-edge:\n([\s\S]*?)(?=\n {2}[a-z-]+:\n)/.exec(workflow)?.[1]).not.toContain('download-artifact')
  })
})
describe('what a workflow is allowed to fetch', () => {
  const folder = join(HERE, '.github', 'workflows')
  const workflows = readdirSync(folder).filter((name) => name.endsWith('.yml'))
  test('is nothing it fetches while it runs', () => {
    const fetching: string[] = []
    for (const name of workflows) {
      const held = readFileSync(join(folder, name), 'utf8')
      for (const line of held.split(/\r?\n/)) {
        if (/^\s*#/.test(line)) continue
        if (/\b(?:npx|pnpm dlx|npm exec|yarn dlx|uvx|pipx run)\b/.test(line)) {
          fetching.push(`${name}: ${line.trim()}`)
        }
      }
    }
    expect(fetching).toEqual([])
  })
  test('and a change to any of it has to have been read', () => {
    const owners = repo('.github', 'CODEOWNERS')
    for (const path of [
      '/.github/workflows/**',
      '/packaging/**',
      '/apps/desktop/src-tauri/tauri.conf.json',
      '/pnpm-lock.yaml',
    ]) {
      expect(owners, path).toContain(`${path} @`)
    }
  })
})
describe('a check that stops the app', () => {
  test('waits until it is gone before its folders go, in every workflow and script', () => {
    const places = [
      ...readdirSync(join(HERE, '.github', 'workflows'))
        .filter((name) => name.endsWith('.yml'))
        .map((name) => join('.github', 'workflows', name)),
      ...readdirSync(join(HERE, 'scripts'))
        .filter((name) => name.endsWith('.sh') && name !== 'stop-app.sh')
        .map((name) => join('scripts', name)),
    ]
    const bare = places.flatMap((place) =>
      repo(place)
        .split(/\r?\n/)
        .filter((line) => /\bpkill\b/.test(line))
        .map((line) => `${place}: ${line.trim()}`),
    )
    expect(bare).toEqual([])
    expect(repo('scripts', 'stop-app.sh')).toMatch(/pgrep -f "\$1" >\/dev\/null \|\| return 0/)
  })
})
describe('a check that cannot hang', () => {
  const workflow = repo('.github', 'workflows', 'check.yml')
  const jobsOf = (text: string): string[] =>
    text
      .slice(text.indexOf('\njobs:\n'))
      .split(/\n(?= {2}[\w-]+:\n)/)
      .slice(1)
      .flatMap((job) => {
        const called = /^ {4}uses: \.\/(\.github\/workflows\/[\w-]+\.yml)$/m.exec(job)?.[1]
        return called ? jobsOf(repo(called)) : [job]
      })
  const jobs = jobsOf(workflow)
  test('gives every job a time limit, in the workflows it calls too', () => {
    expect(jobs.length).toBeGreaterThan(5)
    expect(jobs.some((job) => job.includes('tauri android build'))).toBe(true)
    const unbounded = jobs
      .filter((job) => !/^ {4}timeout-minutes: \d+$/m.test(job))
      .map((job) => job.trim().split(':')[0])
    expect(unbounded).toEqual([])
  })
  test('and fetches its packages in a bounded time', () => {
    const unbounded = workflow
      .split(/\r?\n/)
      .filter((line) => !/^\s*#/.test(line))
      .filter((line) => /\bapt(?:-get)? (?:install|update)\b|--with-deps\b/.test(line))
    expect(unbounded).toEqual([])
  })
})
describe('the AppImage where AppArmor restricts user namespaces', () => {
  test("starts without asking anything before Orden does, in place of quick-sharun's hook", () => {
    expect(repo('scripts', 'linux-cef.sh')).toContain(
      '"/bin/fix-namespaces.hook\\":\\"$here/packaging/appimage/fix-namespaces.hook',
    )
    const ran = spawnSync('sh', [join(ROOT, 'appimage', 'fix-namespaces.hook')], {
      encoding: 'utf8',
      timeout: 5000,
      env: { PATH: process.env.PATH, APPIMAGE: '/tmp/Orden.AppImage' },
    })
    expect([ran.status, ran.stdout, ran.stderr]).toEqual([0, '', ''])
  })
  test('and the release starts it with the restriction on', () => {
    expect(repo('.github', 'workflows', 'release.yml')).not.toContain('apparmor_restrict_unprivileged_userns')
  })
})
describe('a Mac app the build script makes', () => {
  const built = (car: string, plist: string, ...asked: string[]) => {
    const root = mkdtempSync(join(tmpdir(), 'orden-mac-'))
    const tauri = join(root, 'apps', 'desktop', 'src-tauri')
    for (const at of [join(root, 'scripts'), join(root, 'bin'), join(tauri, 'linux'), join(tauri, 'target')]) {
      mkdirSync(at, { recursive: true })
    }
    cpSync(join(HERE, 'scripts', 'linux-cef.sh'), join(root, 'scripts', 'linux-cef.sh'))
    for (const at of [tauri, join(tauri, 'linux')]) {
      writeFileSync(join(at, 'Cargo.toml'), 'tauri = { version = "=3.0.0" }\n')
      writeFileSync(join(at, 'Cargo.lock'), '')
    }
    const fake = (name: string, body: string) => {
      writeFileSync(join(root, 'bin', name), `#!/bin/sh\n${body}\n`)
      chmodSync(join(root, 'bin', name), 0o755)
    }
    fake('uname', 'echo Darwin')
    fake(
      'npx',
      `app=src-tauri/target/release/bundle/macos/Orden.app/Contents; mkdir -p $app/Resources; printf '${car}' >$app/Resources/Assets.car; echo '${plist}' >$app/Info.plist`,
    )
    return spawnSync('bash', [join(root, 'scripts', 'linux-cef.sh'), 'tauri', 'build', ...asked], {
      encoding: 'utf8',
      timeout: 20_000,
      env: { ...process.env, PATH: `${join(root, 'bin')}:${process.env.PATH ?? ''}` },
    }).status
  }
  test('fails when the icon with the dark look did not get into it', () => {
    expect(built('car', '<key>CFBundleIconName</key>')).toBe(0)
    expect(built('', '<key>CFBundleIconName</key>')).toBe(1)
    expect(built('car', '<key>CFBundleIconFile</key>')).toBe(1)
    expect(built('', '', '--no-bundle')).toBe(0)
  })
})
describe('the phones, linted before a push to unstable finds them', () => {
  const clippies = (text: string) => [...text.matchAll(/cargo clippy(?:[^\n]*\\\n)*[^\n]*/g)].map((one) => one[0])
  const published = clippies(repo('.github', 'workflows', 'publish-mobile.yml'))
  const check = repo('.github', 'workflows', 'check.yml')
  const job = check.slice(check.indexOf('\n  mobile-clippy:\n')).split(/\n(?= {2}[\w-]+:\n)/)[1] ?? ''
  test('every target the release lints with warnings as errors, check lints the same way', () => {
    const targets = published
      .filter((line) => line.includes('-D warnings'))
      .map((line) => /--target (\S+)/.exec(line)?.[1])
    expect(targets).toEqual(['aarch64-linux-android', 'aarch64-apple-ios'])
    const matrix = [...job.matchAll(/^ +target: ([\w-]+)$/gm)].map((one) => one[1])
    expect(matrix).toEqual(targets)
    const [lint = ''] = clippies(job)
    expect(lint).toContain('--target "$TARGET"')
    expect(lint).toContain('-D warnings')
    expect(job).toContain('TARGET: ${{ matrix.target }}')
  })
  test('a check asked for the Rust of any desktop lints the phones too', () => {
    const step = check.slice(check.indexOf('\n      - id: plan\n')).split(/\n(?= {2}[\w-]+:\n)/)[0]!
    const all = /^ {10}ALL: (.+)$/m.exec(step)![1]!
    const script = step.split(/^ {8}run: \|\n/m)[1]!.replace(/^ {10}/gm, '')
    const out = join(mkdtempSync(join(tmpdir(), 'plan-')), 'out')
    const plan = (asked: string) => {
      writeFileSync(out, '')
      const env = {
        PATH: process.env.PATH,
        GITHUB_EVENT_NAME: 'workflow_dispatch',
        ASKED: asked,
        ALL: all,
        GITHUB_OUTPUT: out,
      }
      const ran = spawnSync('bash', ['-c', script], { encoding: 'utf8', timeout: 5000, env })
      expect(ran.status, ran.stdout + ran.stderr).toBe(0)
      return /^jobs=(.*)$/m.exec(readFileSync(out, 'utf8'))![1]!
    }
    const desktops = ['rust-linux', 'rust-windows', 'rust-macos', 'windows-probe', 'rust-linux rust-windows rust-macos']
    for (const asked of [...desktops, 'test\trust-linux', 'all']) {
      expect(plan(asked), asked).toContain(' mobile-clippy ')
    }
    expect(plan('test\trust-linux')).toMatch(/^ test rust-linux /)
    expect(plan('rust-linux mobile-clippy').match(/mobile-clippy/g)).toHaveLength(1)
    expect(plan('test lint walks smoke')).not.toContain('mobile-clippy')
  })
})
describe('what Orden claims to open', () => {
  const tauri = (...parts: string[]) => repo('apps', 'desktop', 'src-tauri', ...parts)
  test('no file type in any bundle but a PDF, on Linux HTML, and on a Mac plain text, each only offered', () => {
    for (const config of ['tauri.conf.json', 'tauri.macos.conf.json']) {
      expect(tauri(config), config).not.toContain('fileAssociations')
    }
    expect(tauri('Info.ios.plist')).not.toContain('CFBundleDocumentTypes')
    for (const plist of ['Info.plist', 'Info.ios.plist']) {
      expect(tauri(plist), plist).not.toContain('UTImportedTypeDeclarations')
    }
    const types = /<key>CFBundleDocumentTypes<\/key>[\s\S]*?\n\t<\/array>/.exec(tauri('Info.plist'))
    expect(types?.[0].match(/<string>[^<]*<\/string>/g)).toEqual([
      '<string>PDF document</string>',
      '<string>pdf.icns</string>',
      '<string>Viewer</string>',
      '<string>Alternate</string>',
      '<string>com.adobe.pdf</string>',
      '<string>Text document</string>',
      '<string>Viewer</string>',
      '<string>Alternate</string>',
      '<string>public.plain-text</string>',
    ])
    const linux = JSON.parse(tauri('tauri.linux.conf.json')) as {
      bundle: { fileAssociations: { ext: string[]; mimeType: string; rank: string }[] }
    }
    expect(linux.bundle.fileAssociations).toMatchObject([
      { ext: ['pdf'], mimeType: 'application/pdf', rank: 'Alternate' },
      { ext: ['html', 'htm'], mimeType: 'text/html', rank: 'Alternate' },
    ])
    expect(tauri('wix', 'browser.wxs')).not.toMatch(/<(ProgId|Extension)\b/)
    expect(tauri('wix', 'pdf.wxs')).not.toMatch(/<(ProgId|Extension)\b/)
    expect(tauri('wix', 'pdf.wxs')).not.toContain(String.raw`Key="Software\Classes\.pdf" `)
  })
  const opened = [...tauri('installer.nsh').matchAll(/Classes\\\.(\w+)\\OpenWithProgids" "\w+" ""/g)].map(
    (one) => one[1],
  )
  test('every type it opens shows its own document icon where the default reader names one', () => {
    const windows = JSON.parse(tauri('tauri.windows.conf.json')) as {
      bundle: { resources: Record<string, string> }
    }
    const mac = JSON.parse(tauri('tauri.macos.conf.json')) as {
      bundle: { macOS: { files: Record<string, string> } }
    }
    const script = tauri('installer.nsh')
    const fragments = readdirSync(join(HERE, 'apps', 'desktop', 'src-tauri', 'wix'))
      .map((file) => tauri('wix', file))
      .join('\n')
    const plist = tauri('Info.plist')
    expect(opened.length).toBeGreaterThan(0)
    for (const ext of opened) {
      expect(windows.bundle.resources[`icons/documents/${ext}.ico`], ext).toBe(`documents/${ext}.ico`)
      const progId = new RegExp(
        String.raw`WriteRegStr SHCTX "Software\\Classes\\\.${ext}\\OpenWithProgids" "(\w+)" ""`,
      ).exec(script)?.[1]
      expect(progId, ext).toBeDefined()
      expect(script).toContain(
        `WriteRegStr SHCTX "Software\\Classes\\${progId}\\DefaultIcon" "" "$INSTDIR\\documents\\${ext}.ico"`,
      )
      expect(fragments).toContain(
        `Key="Software\\Classes\\${progId}\\DefaultIcon" Type="string" Value="[INSTALLDIR]documents\\${ext}.ico"`,
      )
      expect(mac.bundle.macOS.files[`Resources/${ext}.icns`], ext).toBe(`icons/documents/${ext}.icns`)
    }
    const icons = [...plist.matchAll(/<key>CFBundleTypeIconFile<\/key>\s*<string>([^<]+)<\/string>/g)].map(
      (one) => one[1],
    )
    expect(icons).toEqual(opened.map((ext) => `${ext}.icns`))
  })
  test("and never the type's own icon, which is the system's", () => {
    const fragments = readdirSync(join(HERE, 'apps', 'desktop', 'src-tauri', 'wix'))
      .map((file) => tauri('wix', file))
      .join('\n')
    for (const [name, text] of [
      ['installer.nsh', tauri('installer.nsh')],
      ['wix', fragments],
    ] as const) {
      expect(text, name).not.toMatch(/Classes\\\.\w+\\DefaultIcon/)
    }
    expect(tauri('Info.plist')).not.toContain('UTExportedTypeDeclarations')
  })
  test('no Linux package gives a file type an icon or a definition, Orden owning none', () => {
    const lists = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((one) =>
        one.isDirectory() ? lists(join(dir, one.name)) : [join(dir, one.name)],
      )
    const files = [
      ...lists(ROOT).filter((file) => !/(node-sources\.json|\.md)$/.test(file)),
      ...['tauri.conf.json', 'tauri.linux.conf.json'].map((name) => join(HERE, 'apps', 'desktop', 'src-tauri', name)),
    ]
    for (const file of files) {
      const text = readFileSync(file, 'utf8')
      expect(text, file).not.toMatch(/icons\/[^\s"']*\/mimetypes\/|share\/mime\/packages/)
    }
    const wayland = repo('.github', 'workflows', 'wayland.yml')
    const job = (name: string) =>
      new RegExp(String.raw`\n  ${name}:\n([\s\S]*?)(?=\n  [a-z-]+:\n|$)`).exec(wayland)?.[1]
    for (const name of ['deb', 'rpm']) {
      expect(job(name), name).toContain("grep -E '/mimetypes/|/mime/packages/'")
    }
    expect(job('build')).toContain("grep -E '/mime/packages/|/mimetypes/application-pdf\\.'")
  })
  test('an install claims no file type and forgets the ones it used to', () => {
    const script = tauri('installer.nsh')
    const [, install = '', uninstall = ''] = script.split(/!macro NSIS_HOOK_POSTINSTALL|!macro NSIS_HOOK_POSTUNINSTALL/)
    const writes = script.split('\n').filter((line) => line.trim().startsWith('WriteRegStr'))
    expect(writes.length).toBeGreaterThan(0)
    for (const line of writes) {
      expect(line).not.toMatch(/FileAssociations|Classes\\\.m/)
    }
    expect(install).toContain('!insertmacro ORDEN_FORGET_FILES')
    expect(uninstall).toContain('!insertmacro ORDEN_FORGET_FILES')
    for (const ext of ['md', 'markdown', 'mdown', 'mkd']) {
      expect(script).toContain(`!insertmacro ORDEN_FORGET_EXTENSION "${ext}"`)
    }
  })
  const desktops = {
    'flathub/so.orden.Orden.desktop': read('flathub', 'so.orden.Orden.desktop'),
    'nix/orden.desktop': read('nix', 'orden.desktop'),
    'snap/snapcraft.yaml': read('snap', 'snapcraft.yaml'),
  }
  test('a Linux desktop entry is a browser and a reader of PDFs and HTML files, no editor of files', () => {
    for (const [name, entry] of Object.entries(desktops)) {
      expect(entry, name).toContain(
        'MimeType=x-scheme-handler/http;x-scheme-handler/https;application/pdf;text/html;\n',
      )
      expect(entry, name).toMatch(/^\s*Exec=orden %U$/m)
      expect(entry, name).not.toContain('text/markdown')
      expect(entry, name).not.toContain('%F')
    }
  })
  test('no package manager lists a file type', () => {
    expect(read('chocolatey', 'orden.nuspec')).not.toMatch(/file association/i)
  })
})
describe('the package that was nib', () => {
  const orden = read('chocolatey', 'orden.nuspec')
  const nib = read('chocolatey', 'nib.nuspec')
  const versionOf = (nuspec: string) => /<version>([^<]+)<\/version>/.exec(nuspec)?.[1]
  const publish = repo('.github', 'workflows', 'publish.yml')
  const job = (name: string) =>
    new RegExp(`\n {2}${name}:\n([\\s\\S]*?)(?=\n {2}[a-z-]+:\n|$)`).exec(publish)?.[1] ?? ''
  test('orden is the package Orden is in', () => {
    expect(orden).toContain('<id>orden</id>')
    expect(orden).toContain('<file src="tools\\**" target="tools" />')
  })
  test('nib is deprecated the way Chocolatey asks: a title, a dependency, no files, no icon', () => {
    expect(nib).toContain('<id>nib</id>')
    expect(nib).toMatch(/<title>\[Deprecated\] /)
    expect(nib).toContain('<files />')
    expect(nib).not.toContain('<iconUrl>')
    expect(nib).toContain(`<dependency id="orden" version="${versionOf(orden)}" />`)
  })
  test('and its version is the release the two were bumped to', () => {
    expect(versionOf(nib)).toBe(versionOf(orden))
  })
  test('Chocolatey pushes orden, and nib once more: after orden is listed, until nib is listed as deprecated', () => {
    const chocolatey = job('chocolatey')
    expect(chocolatey).toContain("if ! listed orden | grep -q '<entry>'; then")
    expect(chocolatey).toContain("if listed nib | grep -q '<d:Title>\\[Deprecated\\]'; then")
    expect(chocolatey).toContain('echo "PACKAGES=orden:$VERSION" >> "$GITHUB_ENV"')
    expect(chocolatey).toContain('echo "PACKAGES=orden:$VERSION nib:$VERSION.$day" >> "$GITHUB_ENV"')
    expect(chocolatey).toMatch(/409 \\\(Conflict\\\)/)
  })
  test("Scoop's orden takes over what nib kept, once", () => {
    const scoop = JSON.parse(read('scoop', 'orden.json')) as { installer: { script: string[] } }
    expect(scoop.installer.script.join('\n')).toContain("Join-Path (Split-Path $persist_dir) 'nib'")
  })
  test('and removes the junction as a link alone, on install and on uninstall', () => {
    const scoop = JSON.parse(read('scoop', 'orden.json')) as {
      installer: { script: string[] }
      uninstaller: { script: string[] }
    }
    const uninstall = scoop.uninstaller.script.join('\n')
    expect(uninstall).toContain("$appdata.LinkType -eq 'Junction') { $appdata.Delete() }")
    expect(uninstall).not.toMatch(/Remove-Item "\$env:APPDATA[^"]*" [^\n]*-Recurse/)
    const install = scoop.installer.script.join('\n')
    expect(install).toContain("if ($item.LinkType -eq 'Junction') {\n        # The link alone")
    expect(install).toContain('$item.Delete()')
  })
  test('Scoop publishes orden and moves the nib it finds to the deprecated folder, as it is', () => {
    const scoop = job('scoop')
    expect(scoop).toContain('mv orden.json bucket/orden.json')
    expect(scoop).toContain('if [ -f bucket/nib.json ]; then')
    expect(scoop).toContain('bucket/nib.json > deprecated/nib.json')
    expect(scoop).toContain('git rm -q bucket/nib.json')
    expect(scoop).toContain('git add -A bucket deprecated')
  })
  test('no switch holds the new names back', () => {
    expect(publish).not.toContain('RENAME')
  })
})
describe('the apt repository', () => {
  const workflow = repo('.github', 'workflows', 'apt.yml')
  const fingerprint = /APT_KEY_FINGERPRINT: ([0-9A-F]{40})/.exec(workflow)?.[1] ?? ''
  test('signs with the key whose fingerprint the page and the docs give', () => {
    expect(fingerprint).toHaveLength(40)
    const spaced = (fingerprint.match(/.{4}/g) ?? []).join(' ')
    expect(read('apt', 'README.md')).toContain(spaced)
    expect(read('apt', 'index.html')).toContain(spaced)
    expect(read('linux.md')).toContain(fingerprint)
    expect(read('apt', 'orden-archive-keyring.asc')).toMatch(/^-----BEGIN PGP PUBLIC KEY BLOCK-----/)
  })
  test('is written for stable by publish.yml and for unstable by release.yml', () => {
    const publish = repo('.github', 'workflows', 'publish.yml')
    const release = repo('.github', 'workflows', 'release.yml')
    for (const [caller, suite] of [
      [publish, 'stable'],
      [release, 'unstable'],
    ] as const) {
      expect(caller).toMatch(
        new RegExp(String.raw`uses: \./\.github/workflows/apt\.yml
\s+with:
\s+suite: ${suite}
`),
      )
      expect(caller).not.toContain('gh workflow run apt.yml')
    }
    expect(repo('.github', 'workflows', 'apt.yml')).toContain('workflow_call:')
  })
  test('says its own address where the workflow writes it in', () => {
    for (const page of ['README.md', 'index.html']) {
      expect(read('apt', page)).toContain('@BASE@/orden-archive-keyring.asc')
    }
  })
})
describe('the rpm repository', () => {
  const workflow = repo('.github', 'workflows', 'rpm.yml')
  const apt = repo('.github', 'workflows', 'apt.yml')
  const field = (text: string, name: string) => new RegExp(`${name}: (\\S+)`).exec(text)?.[1]
  test("is apt's key, bucket and account, and no secret of its own", () => {
    for (const name of ['APT_KEY_FINGERPRINT', 'R2_BUCKET', 'CF_ACCOUNT_ID']) {
      expect(field(workflow, name), name).toBe(field(apt, name))
    }
    const secrets = new Set([...workflow.matchAll(/secrets\.([A-Z_]+)/g)].map((found) => found[1]))
    expect([...secrets].sort()).toEqual(['APT_SIGNING_KEY', 'CLOUDFLARE_API_TOKEN'])
  })
  test('is written for stable by publish.yml and for unstable by release.yml', () => {
    for (const [caller, suite] of [
      [repo('.github', 'workflows', 'publish.yml'), 'stable'],
      [repo('.github', 'workflows', 'release.yml'), 'unstable'],
    ] as const) {
      expect(caller).toMatch(
        new RegExp(String.raw`uses: \./\.github/workflows/rpm\.yml
\s+with:
\s+suite: ${suite}
`),
      )
    }
    expect(workflow).toContain('workflow_call:')
  })
  test('goes into the bucket only once Fedora and openSUSE have installed it, on both architectures', () => {
    const publish = /\n {2}publish:\n([\s\S]*?)(?=\n {2}[a-z-]+:\n|$)/.exec(workflow)?.[1] ?? ''
    expect(publish).toContain('needs: [write, try]')
    for (const one of ['fedora:latest', 'opensuse/tumbleweed:latest', 'ubuntu-24.04-arm']) {
      expect(workflow).toContain(one)
    }
  })
  test('signs every package and its index, and reads them back with the published key', () => {
    const script = repo('scripts', 'rpm-repo.sh')
    expect(script).toContain('rpmsign --addsign')
    expect(script).toContain('repomd.xml.asc')
    expect(script).toContain('packaging/apt/orden-archive-keyring.asc')
    expect(script).toMatch(/rpmkeys --dbpath "\$keys" --checksig/)
  })
  test('is given out as rpm.orden.so, and writes all it serves there under rpm/', () => {
    expect(field(workflow, 'RPM_BASE_URL')).toBe('https://rpm.orden.so')
    expect(repo('scripts', 'rpm-repo.sh')).toContain('base=${RPM_BASE_URL:-https://rpm.orden.so}')
    expect(repo('scripts', 'rpm-repo.sh')).toContain('cp "$public" rpm/orden-archive-keyring.asc')
    expect(workflow).toContain('for file in rpm/*.repo rpm/orden-archive-keyring.asc; do')
    for (const line of ['https://rpm.orden.so/orden.repo', 'orden-unstable.repo']) {
      expect(repo('README.md')).toContain(line)
    }
    expect(repo('README.md')).not.toContain('apt.orden.so/rpm')
  })
  test('hands readers a .repo file that checks both signatures against the published key', () => {
    const file = read('rpm', 'orden.repo')
    for (const line of [
      'gpgcheck=1',
      'repo_gpgcheck=1',
      'gpgkey=@BASE@/orden-archive-keyring.asc',
      'baseurl=@BASE@/@SUITE@',
    ]) {
      expect(file).toContain(line)
    }
  })
  test('asks for libraries by the names Fedora and openSUSE both give them', () => {
    const config = JSON.parse(repo('apps', 'desktop', 'src-tauri', 'tauri.conf.json')) as {
      bundle: { linux: { rpm: { depends: string[] } } }
    }
    const depends = config.bundle.linux.rpm.depends
    expect(depends.length).toBeGreaterThan(0)
    for (const one of depends) expect(one).toMatch(/^lib[\w.+-]+\.so(\.\d+)*\(\)\(64bit\)$/)
    expect(depends).toContain('libgtk-4.so.1()(64bit)')
  })
})
describe('the snap workflow', () => {
  const snapYml = repo('.github', 'workflows', 'snap.yml')
  test('is called for a release and for edge', () => {
    expect(snapYml).toContain('workflow_call:')
    expect(repo('.github', 'workflows', 'publish-linux.yml')).toContain('uses: ./.github/workflows/snap.yml')
    const release = repo('.github', 'workflows', 'release.yml')
    expect(release).toMatch(
      /uses: \.\/\.github\/workflows\/snap\.yml\n\s+with:\n\s+tag: \$\{\{ needs\.version\.outputs\.tag \}\}/,
    )
    expect(release).not.toContain('gh workflow run snap.yml')
  })
  test('puts edge in the edge channel at devel grade and a release in stable', () => {
    expect(snapYml).toContain("echo 'channel=edge'")
    expect(snapYml).toContain("echo 'grade=devel'")
    expect(snapYml).toContain("echo 'channel=stable'")
    expect(snapYml).toContain('release: ${{ steps.channel.outputs.channel }}')
  })
  test("sets the checksum line to its own architecture's digest", () => {
    expect(snapYml).toContain('if [ "$ARCH" = arm64 ]; then own=$arm64; else own=$amd64; fi')
    expect(snapYml).toContain('source-checksum: sha256/).*|\\1$own|')
  })
})
describe('the Linux publishing workflow', () => {
  const linux = repo('.github', 'workflows', 'publish-linux.yml')
  const release = repo('.github', 'workflows', 'release.yml')
  test('is called by release.yml with the release tag', () => {
    expect(linux).toContain('workflow_call:')
    expect(linux).not.toMatch(/^\s+release:\s*$/m)
    expect(release).toMatch(
      /uses: \.\/\.github\/workflows\/publish-linux\.yml\n\s+with:\n\s+tag: \$\{\{ needs\.version\.outputs\.tag \}\}/,
    )
    expect(release).not.toContain('gh workflow run publish-linux.yml')
  })
  test('publishes a stable tag and nothing else', () => {
    const stable = "if: ${{ startsWith(inputs.tag, 'v') && !contains(inputs.tag, '-') }}"
    expect(linux.split(stable)).toHaveLength(2)
  })
})
describe('the Nix edge', () => {
  const release = repo('.github', 'workflows', 'release.yml')
  const job = /\n {2}nix-edge:\n([\s\S]*?)\n {2}\S/.exec(`${release}\n  .`)?.[1] ?? ''
  test('is pinned to an edge build of both architectures', () => {
    const pin = JSON.parse(read('nix', 'edge.json'))
    expect(pin.version).toMatch(/^\d+\.\d+\.\d+-\d+$/)
    expect(pin.tag).toBe('edge')
    expect(pin.asset).toBe('Orden')
    expect(Object.keys(pin.hashes).sort()).toEqual(['aarch64-linux', 'x86_64-linux'])
    for (const hash of Object.values(pin.hashes)) {
      expect(hash).toMatch(/^sha256-[A-Za-z0-9+/]{43}=$/)
    }
  })
  test('is read by the flake, which builds it as it builds the release', () => {
    const flake = read('nix', 'flake.nix')
    expect(flake).toContain('builtins.readFile ./edge.json')
    expect(flake).toContain('mkRelease (edgePin // { pname = "orden-unstable"; }) pkgs')
    expect(flake).toContain('orden = mkRelease stable pkgs;')
  })
  test('is moved after every edge build, on the run token alone', () => {
    expect(job).toContain("needs.version.outputs.rolling == 'true'")
    expect(job).toContain('node scripts/bump-packaging.mjs edge "$VERSION"')
    expect(job).toContain('git push -q origin HEAD:unstable')
    expect(job).not.toContain('secrets.')
    expect(job).not.toMatch(/--force|-f origin/)
  })
  test('and its own push builds nothing', () => {
    const edge = repo('.github', 'workflows', 'edge.yml')
    const apart = /^ +APART: '(.*)'$/m.exec(edge)?.[1] ?? ''
    expect(new RegExp(apart).test('packaging/nix/edge.json')).toBe(true)
    expect(new RegExp(apart).test('packaging/nix/flake.nix')).toBe(false)
    expect(release).not.toContain('branches: [unstable]')
  })
  test('is started out of the pushed flake the way the release is', () => {
    expect(release).toMatch(
      /\n {4}if: \$\{\{ !cancelled\(\) && needs\.nix-edge\.result == 'success' \}\}\n[\s\S]*?uses: \.\/\.github\/workflows\/nix\.yml\n\s+with:\n\s+flake: github:\$\{\{ github\.repository \}\}\/\$\{\{ needs\.nix-edge\.outputs\.sha \}\}\?dir=packaging\/nix\n\s+package: orden-unstable/,
    )
  })
})
describe('the packaging bump', () => {
  const kinds = [
    'linux-x64.deb',
    'linux-arm64.deb',
    'windows-x64-setup.exe',
    'windows-arm64-setup.exe',
    'windows-x64.msi',
    'windows-arm64.msi',
    'macos-arm64.dmg',
    'macos-x64.dmg',
  ]
  const moved = [
    'nix/flake.nix',
    'snap/snapcraft.yaml',
    'scoop/orden.json',
    'chocolatey/orden.nuspec',
    'chocolatey/nib.nuspec',
    'chocolatey/tools/chocolateyinstall.ps1',
    'homebrew/orden.rb',
  ]
  const hex = (version: string, kind: string) => createHash('sha256').update(`${version} ${kind}`).digest('hex')
  const sri = (digest: string) => `sha256-${Buffer.from(digest, 'hex').toString('base64')}`
  const bump = (at: string, version: string) => {
    const release = {
      draft: false,
      prerelease: false,
      assets: kinds.map((kind) => ({
        name: `Orden-${version}-${kind}`,
        digest: `sha256:${hex(version, kind)}`,
      })),
    }
    return spawnSync(
      process.execPath,
      ['--import', join(at, 'fetch.mjs'), join(at, 'scripts', 'bump-packaging.mjs'), `v${version}`],
      { encoding: 'utf8', env: { ...process.env, RELEASE: JSON.stringify(release) } },
    )
  }
  test('finds every line it rewrites in the files as committed, and again in what it wrote', () => {
    const at = mkdtempSync(join(tmpdir(), 'orden-bump-'))
    mkdirSync(join(at, 'scripts'))
    cpSync(join(HERE, 'scripts', 'bump-packaging.mjs'), join(at, 'scripts', 'bump-packaging.mjs'))
    cpSync(ROOT, join(at, 'packaging'), { recursive: true })
    writeFileSync(
      join(at, 'fetch.mjs'),
      'const release = JSON.parse(process.env.RELEASE)\n' +
        'globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => release })\n',
    )
    const current = /release = \{[^}]*?\s*version = "([^"]+)";/.exec(read('nix', 'flake.nix'))?.[1]
    const parts = /^(\d+)\.(\d+)\.\d+$/.exec(current ?? '')
    expect(parts, current).not.toBeNull()
    const major = Number(parts?.[1])
    const minor = Number(parts?.[2])
    let before = current ?? ''
    for (const version of [`${major}.${minor + 1}.0`, `${major}.${minor + 2}.0`]) {
      const ran = bump(at, version)
      expect(ran.stderr, version).toBe('')
      expect(ran.status, version).toBe(0)
      const text = (path: string) => readFileSync(join(at, 'packaging', path), 'utf8')
      for (const path of moved) {
        expect(text(path), path).toContain(version)
        expect(text(path), path).not.toContain(before)
      }
      const deb = hex(version, 'linux-x64.deb')
      const debArm = hex(version, 'linux-arm64.deb')
      expect(text('nix/flake.nix')).toContain(sri(deb))
      expect(text('nix/flake.nix')).toContain(sri(debArm))
      expect(text('snap/snapcraft.yaml')).toContain(`on amd64: sha256/${deb}`)
      expect(text('snap/snapcraft.yaml')).toContain(`on arm64: sha256/${debArm}`)
      expect(text('snap/snapcraft.yaml')).toContain(`source-checksum: sha256/${deb}`)
      expect(text('scoop/orden.json')).toContain(hex(version, 'windows-arm64-setup.exe'))
      expect(text('chocolatey/tools/chocolateyinstall.ps1')).toContain(hex(version, 'windows-arm64.msi').toUpperCase())
      expect(text('homebrew/orden.rb')).toContain(hex(version, 'macos-arm64.dmg'))
      expect(text('homebrew/orden.rb')).toContain(hex(version, 'macos-x64.dmg'))
      before = version
    }
  })
})
describe('the OpenCode Orden downloads on first use', () => {
  const pin = JSON.parse(repo('apps', 'desktop', 'src-tauri', 'opencode.json')) as {
    version: string
    bun: string
    sha512: Record<string, string>
    bytes: Record<string, number>
  }
  const merged = (triple: string) => {
    const ran = spawnSync(process.execPath, [join(HERE, 'scripts', 'opencode.mjs'), 'config', triple], {
      encoding: 'utf8',
    })
    expect(ran.status, ran.stderr).toBe(0)
    return JSON.parse(ran.stdout) as { bundle?: Record<string, unknown> }
  }
  const platforms = [
    'darwin-arm64',
    'darwin-x64-baseline',
    'linux-arm64',
    'linux-x64-baseline',
    'windows-arm64',
    'windows-x64-baseline',
  ]
  test('is one pinned version, checked by its sha512 and size on all six platforms, the x64 build for CPUs without AVX2', () => {
    expect(pin.version).toMatch(/^\d+\.\d+\.\d+$/)
    expect(Object.keys(pin.sha512).sort()).toEqual(platforms)
    expect(Object.keys(pin.bytes).sort()).toEqual(platforms)
    for (const [platform, digest] of Object.entries(pin.sha512))
      expect(digest, platform).toMatch(/^[A-Za-z0-9+/]{86}==$/)
    for (const [platform, size] of Object.entries(pin.bytes)) expect(size, platform).toBeGreaterThan(1_000_000)
  })
  test('is in no installer: only the Windows guard its commands run through is', () => {
    for (const triple of [
      'aarch64-apple-darwin',
      'x86_64-apple-darwin',
      'x86_64-unknown-linux-gnu',
      'aarch64-unknown-linux-gnu',
    ]) {
      expect(merged(triple), triple).toEqual({})
    }
    for (const triple of ['x86_64-pc-windows-msvc', 'aarch64-pc-windows-msvc']) {
      expect(merged(triple).bundle?.externalBin, triple).toEqual(['binaries/orden-shell'])
    }
    const release = repo('.github', 'workflows', 'release.yml')
    expect(release).not.toMatch(/opencode\.mjs fetch|appimage-carry|opencode-licenses/)
    expect(release).toContain('cargo build -p orden-opencode --bin orden-shell --release --target ${{ matrix.target }}')
    expect(release).toContain('run: node scripts/opencode.mjs newest')
    expect(
      release.match(/scripts\/opencode-app-drive\.py --identifier so\.orden\.Orden --exe/g),
      'Orden itself downloads and starts it',
    ).toHaveLength(3)
  })
  test('is pinned for Nix the same, which carries it set up for its loader', () => {
    expect(read('nix', 'opencode.json')).toBe(repo('apps', 'desktop', 'src-tauri', 'opencode.json'))
    expect(read('nix', 'flake.nix')).toContain('--set ORDEN_OPENCODE_BIN ${opencodeFor pkgs}/bin/opencode')
  })
  test('has its licence and the licence of the Bun it runs on, for the pinned versions', () => {
    const text = repo('apps', 'desktop', 'src', 'lib', 'opencode-client', 'src', 'licences.txt')
    expect(text).toMatch(new RegExp(`^# OpenCode ${pin.version}$`, 'm'))
    expect(text).toMatch(new RegExp(`^# Bun ${pin.bun}, `, 'm'))
    expect(text).toContain('MIT License')
    expect(text).toMatch(/LGPL/)
  })
})
