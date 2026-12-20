import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const SUMS = 'packaging/appimage/downloads.sha256'
const MOVING =
  /https?:\/\/[^\s'"`)]*(?:refs\/heads\/|\/(?:main|master|HEAD)(?:\/|\.(?:zip|tar\.gz)\b)|\/latest\/|@latest\b)[^\s'"`)]*/g
const ACTION = /^[ \t-]*uses:[ \t]*(?!\.\/)[^\s#@]+@(?![0-9a-f]{40}\b)/gm
const SHA = /\b[0-9a-f]{40}\b/
const VERSIONED = /^@?[^@\s]+@[^@\s]+$/

function args(rest: string): string[] {
  return (rest.split(/&&|\|\||[;|)]/)[0] ?? '')
    .split(/\s+/)
    .map((word) => word.replace(/^["']|["']$/g, ''))
    .filter(Boolean)
}

function packages(rest: string, valued: Set<string>): string[] {
  const out: string[] = []
  const words = args(rest)
  for (let i = 0; i < words.length; i++) {
    const word = words[i] ?? ''
    if (valued.has(word)) i++
    else if (!word.startsWith('-')) out.push(word)
  }
  return out
}

const RULES: [RegExp, (rest: string, line: string) => number][] = [
  [
    /\bpip3? install\b([^\n]*)/g,
    (rest) =>
      packages(rest, new Set(['-r', '--requirement', '-c', '--constraint', '-i', '--index-url'])).filter(
        (p) => !p.includes('=='),
      ).length,
  ],
  [/\bchoco install\b([^\n]*)/g, (rest) => (/--version[ =]/.test(rest) ? 0 : 1)],
  [/\bnpx\b([^\n]*)/g, (rest) => (VERSIONED.test(packages(rest, new Set(['-p', '--package']))[0] ?? '') ? 0 : 1)],
  [
    /\bnpm (?:i|install|add)\b([^\n]*)/g,
    (rest) =>
      /(?:^|\s)(?:-g|--global)\b/.test(rest) ? packages(rest, new Set()).filter((p) => !VERSIONED.test(p)).length : 0,
  ],
  [/\bcargo install\b([^\n]*)/g, (rest) => (/--version[ =]|@\d|--rev[ =]/.test(rest) ? 0 : 1)],
  [/\bgit clone\b([^\n]*)/g, (_, line) => (SHA.test(line) ? 0 : 1)],
]

export function unpinned(text: string, sums: Set<string>, commands = true): number {
  const moving = [...text.matchAll(MOVING)].filter(([url]) => !sums.has(url)).length
  const lines = commands ? text.split('\n') : []
  const loose = lines.reduce(
    (sum, line) =>
      sum +
      RULES.reduce(
        (n, [rule, counted]) => n + [...line.matchAll(rule)].reduce((m, hit) => m + counted(hit[1] ?? '', line), 0),
        0,
      ),
    0,
  )
  return moving + [...text.matchAll(ACTION)].length + loose
}

export function pinned(): Set<string> {
  return new Set(
    readFileSync(join(ROOT, SUMS), 'utf8')
      .split('\n')
      .map((line) => line.split(/\s+/)[1] ?? '')
      .filter(Boolean),
  )
}

export function count(): Record<string, number> {
  const sums = pinned()
  const out: Record<string, number> = {}
  const files = execFileSync('git', ['ls-files', '-z', '--', '.github', 'scripts'], { cwd: ROOT, encoding: 'utf8' })
  for (const path of files.split('\0').sort()) {
    if (!path || /^scripts\/ratchets?[/.]/.test(path)) continue
    const found = unpinned(readFileSync(join(ROOT, path), 'utf8'), sums, /\.(?:ya?ml|sh|ps1)$/.test(path))
    if (found > 0) out[path] = found
  }
  return out
}
