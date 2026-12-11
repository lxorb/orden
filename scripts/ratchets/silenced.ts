import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const AWAY =
  /^apps\/desktop-electron\/|^apps\/desktop\/src-tauri\/(?:patches|linux\/tauri-runtime-electron)\/|(?:^|\/)(?:target|node_modules|dist|build)\//
const KINDS: [RegExp, RegExp[]][] = [
  [
    /\.(?:[cm]?[jt]sx?|svelte|css|html)$/,
    [
      /(?:\/\/|\/\*\*?|<!--)\s*(?:eslint(?:-disable|\s)|@ts-expect-error|@ts-ignore|@ts-nocheck|svelte-ignore|prettier-ignore|@vite-ignore)/g,
      /\b(?:test|it|describe)(?:\.(?:concurrent|sequential))*\.(?:skip|todo|fails|only|skipIf|runIf)\b/g,
      /\b(?:ctx|context)\.skip\s*\(/g,
    ],
  ],
  [
    /\.rs$/,
    [
      /#!?\[\s*(?:cfg_attr\s*\([^\]]*?\b)?(?:allow|expect)\s*\(/g,
      /#\[\s*(?:cfg_attr\s*\([^\]]*?\b)?ignore\b/g,
      /#!?\[\s*rustfmt::skip\b/g,
    ],
  ],
  [
    /\.py$/,
    [
      /#\s*(?:noqa|type:\s*ignore|pyright:\s*ignore|pylint:\s*disable)/g,
      /@unittest\.(?:skip\w*|expectedFailure)\b|\.skipTest\s*\(|pytest\.(?:mark\.(?:skip\w*|xfail)|skip\s*\()/g,
    ],
  ],
  [/\.kts?$/, [/@(?:file:)?Suppress(?:Lint)?\s*\(/g]],
  [/\.swift$/, [/swiftlint:disable/g]],
]

export function count(): Record<string, number> {
  const listed = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 })
  const counts: Record<string, number> = {}
  for (const path of listed.split('\0')) {
    const marks = AWAY.test(path) ? [] : (KINDS.find(([files]) => files.test(path))?.[1] ?? [])
    if (marks.length === 0) continue
    const text = readFileSync(join(ROOT, path), 'utf8')
    const found = marks.reduce((sum, mark) => sum + [...text.matchAll(mark)].length, 0)
    if (found > 0) counts[path] = found
  }
  return counts
}
