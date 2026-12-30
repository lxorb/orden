import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { UPDATES } from './update-kinds.mjs'

const REPO = 'lxorb/orden'
const PLATFORMS = [
  { key: 'windows-x86_64', match: (path) => /windows-x64/.test(path) && path.endsWith(`${UPDATES.nsis}.sig`) },
  {
    key: 'windows-aarch64',
    match: (path) => /windows-arm64/.test(path) && path.endsWith(`${UPDATES.nsis}.sig`),
  },
  {
    key: 'linux-x86_64',
    match: (path) => /linux-x64/.test(path) && path.endsWith(`${UPDATES.appimage}.sig`),
  },
  {
    key: 'linux-aarch64',
    match: (path) => /linux-arm64/.test(path) && path.endsWith(`${UPDATES.appimage}.sig`),
  },
  ...['deb', 'rpm'].flatMap((kind) => [
    {
      key: `linux-x86_64-${kind}`,
      match: (path) => /linux-x64/.test(path) && path.endsWith(`${UPDATES[kind]}.sig`),
    },
    {
      key: `linux-aarch64-${kind}`,
      match: (path) => /linux-arm64/.test(path) && path.endsWith(`${UPDATES[kind]}.sig`),
    },
  ]),
]
const MACS = [
  { key: 'darwin-aarch64', match: (path) => /macos-arm64/.test(path) },
  { key: 'darwin-x86_64', match: (path) => /macos-x64/.test(path) },
]
const [, , tag, version, oldest, root] = process.argv
if (!tag || !version || !oldest || !root) {
  console.error('usage: update-manifest.mjs <tag> <version> <oldest> <artifacts-dir>')
  process.exit(1)
}
function walk(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...walk(path))
    else out.push(path)
  }
  return out
}
const files = walk(root).map((path) => path.split('\\').join('/'))
const platforms = {}
for (const { key, match } of PLATFORMS) {
  const signature = files.find(match)
  if (!signature) continue
  const bundle = signature.slice(0, -'.sig'.length)
  platforms[key] = {
    signature: readFileSync(signature, 'utf8').trim(),
    url: `https://github.com/${REPO}/releases/download/${tag}/${bundle.split('/').pop()}`,
  }
}
for (const { key, match } of MACS) {
  const signature = files.find((path) => match(path) && path.endsWith(`${UPDATES.mac}.sig`))
  if (!signature) continue
  const bundle = signature.slice(0, -'.sig'.length)
  platforms[key] = {
    signature: readFileSync(signature, 'utf8').trim(),
    url: `https://github.com/${REPO}/releases/download/${tag}/${bundle.split('/').pop()}`,
  }
}
if (!Object.keys(platforms).length) {
  console.error('no signed bundles found - is TAURI_SIGNING_PRIVATE_KEY set?')
  process.exit(1)
}
process.stdout.write(
  `${JSON.stringify(
    {
      version,
      oldest,
      pub_date: new Date().toISOString(),
      platforms,
    },
    null,
    2,
  )}\n`,
)
