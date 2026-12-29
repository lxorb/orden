import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { judge } from './phone-budget.mjs'

const DESKTOP = join(fileURLToPath(new URL('..', import.meta.url)), 'apps', 'desktop')
async function builtOf(app, platform = 'android') {
  process.env.ORDEN_APP = app
  process.env.TAURI_ENV_PLATFORM = platform
  process.env.TAURI_ENV_TARGET_TRIPLE = platform === 'ios' ? 'aarch64-apple-ios' : 'aarch64-linux-android'
  const { build } = await import(pathToFileURL(createRequire(join(DESKTOP, 'package.json')).resolve('vite')).href)
  const built = await build({ root: DESKTOP, logLevel: 'silent', build: { write: false } })
  const held = new Map()
  const behind = new Map()
  const parts = new Map()
  const rendered = []
  const files = []
  let bytes = 0
  for (const output of [built].flat()) {
    for (const chunk of output.output) {
      if (chunk.fileName === 'licences.txt') continue
      bytes += Buffer.byteLength(chunk.type === 'chunk' ? chunk.code : chunk.source)
      files.push(chunk.fileName)
      if (chunk.type !== 'chunk') continue
      for (const [id, { renderedLength }] of Object.entries(chunk.modules)) {
        const file = id.replace(/\\/g, '/')
        if (renderedLength > 0) rendered.push(file)
        const name = /\/src\/lib\/([^/]+)\//.exec(file)?.[1]
        if (name && renderedLength > 0) held.set(name, (held.get(name) ?? 0) + renderedLength)
        if (DOORS[name] && renderedLength > 0 && !DOORS[name].some((door) => file.endsWith(`/${name}/src/${door}.ts`)))
          behind.set(name, (behind.get(name) ?? 0) + renderedLength)
        const part = name ?? /node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?((?:@[^/]+\/)?[^/]+)/.exec(file)?.[1]
        if (part) parts.set(part, (parts.get(part) ?? 0) + renderedLength)
      }
    }
  }
  return { held, behind, parts, rendered, files, bytes }
}
async function modulesOf(app, platform = 'android') {
  return (await builtOf(app, platform)).held
}
const AI = [
  'ai-chat',
  'ai-sidebar',
  'ai-providers',
  'agents',
  'mcp-servers',
  'agent-verbs',
  'agent-host',
  'agent-docs',
  'agent-protocol',
]
const DOORS = { 'web-backend': ['api', 'internal/here', 'web/reads', 'web/scan', 'web/search', 'web/space-cache'] }
const LEFT = JSON.parse(readFileSync(join(DESKTOP, 'left-out.json'), 'utf8'))
const KEPT_OUT = Object.fromEntries(Object.entries(LEFT).map(([app, names]) => [app, [...AI, ...names]]))
const ICON_SETS = JSON.parse(readFileSync(join(DESKTOP, 'icon-sets.json'), 'utf8'))
const BUDGETS = JSON.parse(readFileSync(join(DESKTOP, 'phone-budgets.json'), 'utf8'))
const ICON_SET_DATA = {
  lucide: ['/lucide-static/tags.json', '/lucide/dist/esm/lucide.mjs', '/lucide/dist/esm/iconsAndAliases.mjs'],
  emoji: ['/emojilib/'],
  'flat-color-icons': ['/@iconify-json/flat-color-icons/'],
  'fluent-emoji-high-contrast': ['/@iconify-json/fluent-emoji-high-contrast/', 'noto-outlines'],
  site: [],
  'simple-icons': ['virtual:brand-icons'],
}
function heaviest(parts) {
  return [...parts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, size]) => `${name} ${size}`)
    .join(', ')
}
async function check(app) {
  const kept = KEPT_OUT[app]
  if (!kept) return [`${app} has no list of modules to keep out`]
  try {
    const { held, behind, parts, rendered, files, bytes } = await builtOf(app)
    const sets = Object.entries(ICON_SET_DATA)
      .filter(
        ([id, marks]) =>
          ICON_SETS[app] &&
          !ICON_SETS[app].includes(id) &&
          marks.some((mark) => rendered.some((file) => file.includes(mark))),
      )
      .map(([id]) => `${app} carries the ${id} icon set, which icon-sets.json does not list for it`)
    const weight = BUDGETS[app]?.webBytes
      ? judge(BUDGETS, app, { webBytes: bytes })
          .filter((row) => !row.passed)
          .map((row) => `${app} ${row.said}; heaviest: ${heaviest(parts)}`)
      : []
    if (BUDGETS[app]?.webBytes) console.log(`${app} webBytes ${bytes.toLocaleString('en-US')}`)
    const fallbacks = files
      .filter((file) => /\.(ttf|otf|woff)$/.test(file))
      .map((file) => `${app} ships ${file}; every webview loads woff2, so ship that alone`)
    return [
      ...kept.filter((name) => held.has(name)).map((name) => `${app} carries ${name} (${held.get(name)} bytes)`),
      ...[...behind].map(
        ([name, size]) => `${app} carries more of ${name} than ${DOORS[name].join(', ')} (${size} bytes)`,
      ),
      ...sets,
      ...weight,
      ...fallbacks,
    ]
  } catch (error) {
    return [`${app} does not build: ${error instanceof Error ? error.message : String(error)}`]
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, app] = process.argv.slice(2)
  if (mode === '--check') {
    let failed = false
    for (const one of app ? [app] : Object.keys(KEPT_OUT)) {
      const problems = await check(one)
      for (const problem of problems) console.error(problem)
      if (!problems.length) {
        console.log(
          `${one} carries none of: ${KEPT_OUT[one].join(', ')}; and of web-backend ${DOORS['web-backend'].join(', ')} alone`,
        )
      }
      failed ||= problems.length > 0
    }
    process.exit(failed ? 1 : 0)
  } else if (mode === '--list' && app) {
    const held = await modulesOf(app)
    for (const [name, bytes] of [...held].sort((a, b) => b[1] - a[1])) console.log(`${name} ${bytes}`)
  } else {
    console.error('usage: node scripts/app-modules.mjs --check [app] | --list <app>')
    process.exit(2)
  }
}
