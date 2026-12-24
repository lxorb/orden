import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from 'vitest'
import { ROOT } from './files'

const THEIRS =
  /^\.claude\/|(?:^|\/)patches\/|\/tauri-runtime-cef\/|^apps\/desktop\/src-tauri\/gen\/(?!android\/)|\/gradlew|\/fixtures\//
const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 })
  .split('\0')
  .filter((path) => path && !THEIRS.test(path) && existsSync(join(ROOT, path)))
function linesWith(kind: RegExp, pattern: RegExp, not = /^$/, without = /(?!)/g): string[] {
  return tracked
    .filter((path) => kind.test(path) && !not.test(path))
    .flatMap((path) =>
      readFileSync(join(ROOT, path), 'utf8')
        .replace(without, '')
        .split('\n')
        .flatMap((line, at) => (pattern.test(line) ? [`${path}:${at + 1}: ${line.trim().slice(0, 80)}`] : [])),
    )
}
const SOURCE = /\.(ts|svelte|rs|css|html|json|jsonc|md|mjs|js|yml)$/
const TESTS = /\.(test|fixture|d)\.ts$|\/(test|tests|e2e)\//

test('the app writes without em dashes, but where smart punctuation types one', () => {
  expect(linesWith(SOURCE, /\u2014/, /^packages\/editor\/src\/typography\.(test\.)?ts$/)).toEqual([])
})

const DRAWS_A_DOT = [
  'apps/desktop/src/lib/export/src/omml.ts',
  'apps/desktop/src/lib/import/src/sources.ts',
  'apps/desktop/src/lib/pages/src/laid.ts',
  'apps/desktop/src/lib/pass-links/src/link-page.ts',
  'apps/desktop/src/lib/pass-sync/src/list.ts',
  'apps/desktop/src/lib/pass-ui/src/FieldRow.svelte',
  'apps/desktop/src/lib/pass-ui/src/TotpRow.svelte',
  'apps/desktop/src/lib/plane/src/picture.ts',
  'apps/desktop/src/lib/quick-add/src/field.ts',
  'apps/desktop/src/lib/ui-kit/src/icons.ts',
  'packages/chats/src/agent.ts',
  'scripts/fake-ai-cli.mjs',
]
test('pieces of text are set apart by layout, never by a middle dot or a bullet', () => {
  const dots = /[\u00b7\u2022\u2219\u2027\u30fb\u22c5]|\\u00b7|\\u2022|&middot;|&bull;/i
  const shown =
    /^(apps\/desktop\/src|apps\/cli|packages|scripts|services\/(sync|machine)\/src)\/.*\.(ts|svelte|css|html|js|mjs)$/
  const places = linesWith(shown, dots, TESTS).map((one) => one.slice(0, one.indexOf(':')))
  expect([...new Set(places)].sort()).toEqual(DRAWS_A_DOT)
})

test('code carries no comment', () => {
  const [none, long] = [/^$/, /("""|''')[\s\S]*?\1|\br(#*)"[\s\S]*?"\2/g]
  const hashed = /^\s*# (?!noqa|type:|shellcheck|yaml-|fmt:|\s*on (?:amd|arm)64:)/
  expect([
    ...linesWith(/\.(rs|kt|kts|swift|gradle|jsonc|css)$/, /^\s*(\/\/(?! swift-tools)|\/\*)/, none, long),
    ...linesWith(/\.(py|sh|ya?ml|toml|nix|ps1|rb|properties|pro)$/, hashed, /\/linux\/Cargo\.toml$/, long),
    ...linesWith(/\.(html|xml|plist)$/, /^\s*<!--/),
  ]).toEqual([])
})

test('a ?? read into a longer expression is in brackets, so `x ?? "".includes(y)` never waits on nothing', () => {
  const literal = /\?\?\s*(?:''|""|\[\]|\{\}|null|undefined|-?\d+|true|false)\s*(?:\.[A-Za-z_]|===|!==|==(?!=)|&&|\|\|)/
  expect(linesWith(/\.(py|ts|js|mjs|svelte)$/, literal, /\/repo-laws\.test\.ts$/)).toEqual([])
})

test('no two files differ in case alone, nor a component from the module beside it, on a disk that ignores case', () => {
  const seen = new Map<string, string>()
  const met = tracked.flatMap((path) => {
    const folded = path.toLowerCase().replace(/\.svelte\.[jt]s$/, '.svelte')
    const other = seen.get(folded)
    seen.set(folded, path)
    return other ? [[other, path]] : []
  })
  expect(met).toEqual([])
})
const lint = (await import(pathToFileURL(join(ROOT, 'eslint.config.js')).href)) as {
  default: { files?: (string | string[])[]; ignores?: string[]; rules?: Record<string, unknown> }[]
}
test('a file the lint config names is there, so no exemption waits for a new file of an old name', () => {
  const named = lint.default
    .filter((block) => block.rules)
    .flatMap(({ files = [], ignores = [] }) => [...files.flat(), ...ignores])
    .map((path) => path.replace(/[^/]*[*{[].*$/, ''))
  expect(named.filter(Boolean).length).toBeGreaterThan(5)
  expect(named.filter((path) => !existsSync(join(ROOT, path)))).toEqual([])
})
test('a lint rule takes its options in one block alone: the last block would silently replace the ones before', () => {
  const own = lint.default.slice(lint.default.findIndex((block) => block.rules && 'no-console' in block.rules))
  const told = own.flatMap((block) =>
    Object.entries(block.rules ?? {}).flatMap(([name, said]) => (Array.isArray(said) ? [name] : [])),
  )
  expect(told.length).toBeGreaterThan(5)
  expect(told.filter((name, at) => told.indexOf(name) !== at)).toEqual([])
})
test('every vitest config takes its clock from scripts/test-clock.ts and the limit of a file and its cache from scripts/test-ends.ts, and every package with tests has one', () => {
  const configs = tracked.filter((path) => /\/vitest[^/]*\.config\.ts$/.test(path))
  const homes = tracked.flatMap((path) => /^((?:apps|packages|services)\/[^/]+)\/.*\.test\.ts$/.exec(path)?.[1] ?? [])
  const pinned = /import \{ fakeTimers \} from '\.\.\/\.\.\/scripts\/test-clock'[^]*\btest: \{\s*fakeTimers\b/
  const ends =
    /import \{ cached, pool \} from '\.\.\/\.\.\/scripts\/test-ends'[^]*\btest: \{\s*fakeTimers,\s*pool,\s*\.\.\.cached\b/
  const own = configs.filter((path) => {
    const text = readFileSync(join(ROOT, path), 'utf8')
    return (
      !pinned.test(text) ||
      text.includes('fakeTimers:') ||
      (path.endsWith('/vitest.config.ts') && (!ends.test(text) || /\b(?:pool|fsModuleCache\w*):/.test(text)))
    )
  })
  expect(own).toEqual([])
  expect([...new Set(homes)].filter((home) => !configs.includes(`${home}/vitest.config.ts`))).toEqual([])
  expect(configs.length).toBeGreaterThan(10)
})
