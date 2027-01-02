import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import type { Plugin, Rolldown } from 'vite'

const WRITTEN = resolve(import.meta.dirname, 'licences')
const TAURI = resolve(import.meta.dirname, 'src-tauri')
const PUBLIC = resolve(import.meta.dirname, 'public')
const GRADLE = join(TAURI, 'gen/android/app/build.gradle.kts')
const TEXT = /^((un)?licen[cs]e|copying|copyright|credits|notices?|ofl)(?![a-z])/i
const CODE = /\.([cm]?[jt]sx?|svelte|rs|css|json|toml|ya?ml|svg|spdx|map)$/i
const GRANT =
  /permission\s+(is|to)\b|redistribution\s+and\s+use|public\s+domain|statement\s+of\s+purpose|^\s*[01]\.\s+definitions/im
const OWN = /^(@orden\/|orden(-|$))/
const WHOLE = ['Apache-2.0', 'MPL-2.0', 'CC0-1.0']
const ANDROID = /^(androidx\..+|com\.google\.android\.material|com\.google\.firebase)$/
const BUNDLED = '# Licenses of bundled dependencies'
const TOOLS = ['vite', 'rolldown']
const HELPER = new RegExp(`^\0(${TOOLS.join('|')})/`)
const MARKS = 'Brand names and logos are trademarks of their owners.'
const require = createRequire(import.meta.url)
const tools = createRequire(require.resolve('vite/package.json'))

interface Shipped {
  name: string
  version?: string
  license?: string | null
}
interface Metadata {
  packages: (Shipped & { id: string; manifest_path: string })[]
  resolve: { root: string; nodes: { id: string; deps: { pkg: string; dep_kinds: { kind: string | null }[] }[] }[] }
}
const read = (file: string) => readFileSync(file, 'utf8').replace(/\r\n?/g, '\n')
const textsIn = (dir: string) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((one) => one.isFile() && TEXT.test(one.name) && !CODE.test(one.name))
    .map((one) => read(join(dir, one.name)).split(BUNDLED)[0] ?? '')
export class Licences {
  private readonly held = new Map<string, { text: string; names: Set<string> }>()
  private readonly missing: string[] = []
  private add(name: string, text: string) {
    const key = text.replace(/\s+/g, '')
    const one = this.held.get(key) ?? { text: text.replace(/^\s*\n|\s+$/g, ''), names: new Set() }
    this.held.set(key, one)
    one.names.add(name)
  }
  package({ name, version = '', license }: Shipped, dirs: Iterable<string>) {
    const path = (of: string) => join(WRITTEN, `${of.replace('/', '__')}.txt`)
    const written = existsSync(path(name)) ? read(path(name)) : ''
    if (OWN.test(name)) {
      for (const dir of dirs) for (const text of textsIn(dir)) this.add(basename(dir), text)
      if (written) this.add(written.split('\n', 1)[0] ?? '', written.slice(written.indexOf('\n')))
      return
    }
    const found = [...dirs].flatMap(textsIn)
    const granted = () => found.some((text) => GRANT.test(text))
    if (!granted() && written) found.push(written)
    const whole = WHOLE.find((id) => license?.includes(id))
    if (!granted() && whole) found.push(read(path(whole)))
    if (!granted()) this.missing.push(`${name} (${String(license)}) comes without its licence: put it in ${path(name)}`)
    for (const text of found) this.add(`${name} ${version}`.trim(), text)
  }
  files(files: Iterable<string>) {
    const packages = new Map<string, { one: Shipped; dirs: Set<string> }>()
    for (const file of files) {
      const dirs: string[] = []
      for (let dir = dirname(file), found = false; !found; dir = dirname(dir)) {
        if (dir === dirname(dir)) throw new Error(`${file} is shipped, and no package holds it`)
        dirs.push(dir)
        const known = packages.get(dir)
        const manifest = join(dir, 'package.json')
        const one = known?.one ?? (existsSync(manifest) ? (JSON.parse(read(manifest)) as Partial<Shipped>) : {})
        if (!one.name || !(one.version ?? OWN.test(one.name))) continue
        packages.set(dir, { one: { ...one, name: one.name }, dirs: new Set([...(known?.dirs ?? []), ...dirs]) })
        found = true
      }
    }
    for (const { one, dirs } of packages.values()) this.package(one, dirs)
  }
  crates() {
    const run = (program: string, args: string[]) =>
      execFileSync(program, args, { cwd: TAURI, encoding: 'utf8', maxBuffer: 1 << 28 })
    const triple = process.env.TAURI_ENV_TARGET_TRIPLE ?? /^host: (.+)$/m.exec(run('rustc', ['-vV']))?.[1] ?? ''
    const said = run('cargo', ['metadata', '--format-version', '1', '--filter-platform', triple])
    const { packages, resolve: graph } = JSON.parse(said) as Metadata
    const uses = new Map(graph.nodes.map((one) => [one.id, one.deps]))
    const linked = new Set([graph.root])
    for (const id of linked)
      for (const { pkg, dep_kinds } of uses.get(id) ?? [])
        if (dep_kinds.some((one) => one.kind === null)) linked.add(pkg)
    for (const one of packages) if (linked.has(one.id)) this.package(one, [dirname(one.manifest_path)])
  }
  android() {
    for (const [, group = '', name = '', version = ''] of read(GRADLE).matchAll(
      /\bimplementation\("([^:"]+):([^:"]+):([^"]+)"\)/g,
    ))
      this.package({ name: `${group}:${name}`, version, license: ANDROID.test(group) ? 'Apache-2.0' : null }, [])
  }
  engine(credits: string) {
    const signs = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'", '&amp;': '&' } as const
    const plain = (html: string) =>
      html.replace(/&(?:lt|gt|quot|#x27|amp);/g, (one) => signs[one as keyof typeof signs])
    for (const one of read(credits).split('<div class="product">').slice(1)) {
      const [, name, text] = /class="title">([^<]+)<[\s\S]*?<pre[^>]*>([^<]+)<\/pre>/.exec(one) ?? []
      if (name && text) this.add(plain(name), plain(text))
      else this.missing.push(`${credits} holds an entry without a name or a licence: ${one.slice(0, 200)}`)
    }
  }
  toString() {
    if (this.missing.length) throw new Error(this.missing.join('\n'))
    const parts = [...this.held.values()].map(({ text, names }) => `${[...names].sort().join('\n')}\n\n${text}`)
    return [MARKS, ...parts.sort()].join(`\n\n${'='.repeat(40)}\n\n`)
  }
}
export function licences(native: boolean) {
  const files = new Set(readdirSync(PUBLIC, { recursive: true, encoding: 'utf8' }).map((one) => join(PUBLIC, one)))
  for (const one of TOOLS) files.add(tools.resolve(`${one}/package.json`))
  const written = ({ source }: { source?: { input: { file?: string | undefined } } | undefined }) => {
    if (source?.input.file) files.add(source.input.file)
  }
  const styles = { postcssPlugin: 'orden-licences-styles', AtRule: written, Rule: written }
  function take(this: Rolldown.PluginContext) {
    for (const id of this.getModuleIds()) {
      if (HELPER.test(id)) continue
      const from = (this.getModuleInfo(id)?.meta as { from?: string[] } | undefined)?.from
      if (!id.startsWith('\0')) files.add(id.replace(/\?.*$/, ''))
      else if (from) for (const one of from) files.add(require.resolve(`${one}/package.json`))
      else this.error(`${id.slice(1)} does not say in meta.from which packages it is made of`)
    }
  }
  const worker: Plugin = { name: 'orden-licences-worker', generateBundle: take }
  const app: Plugin = {
    name: 'orden-licences',
    apply: 'build',
    generateBundle() {
      take.call(this)
      const all = new Licences()
      all.files(files)
      if (native) all.crates()
      if (process.env.CEF_PATH) all.engine(join(process.env.CEF_PATH, 'CREDITS.html'))
      if (process.env.TAURI_ENV_PLATFORM === 'android') all.android()
      this.emitFile({ type: 'asset', fileName: 'licences.bin', source: gzipSync(String(all), { level: 9 }) })
    },
  }
  return { app, worker, styles }
}
