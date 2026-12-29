import { spawnSync } from 'node:child_process'
import { chmod, cp, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const own = dirname(fileURLToPath(import.meta.url))
const shell = process.argv[2]
const dist = join(own, '..', shell, 'dist')
const out = join(dist, 'packed', `web-lab-${shell}`)
const engine = process.env.LAB_ELECTRON ?? join(own, 'node_modules', 'electron', 'dist')

await rm(out, { recursive: true, force: true })
await mkdir(dirname(out), { recursive: true })
await cp(engine, out, { recursive: true, verbatimSymlinks: true })
const name = `web-lab-${shell}`
if (process.platform === 'darwin') {
  const bundle = join(out, `${name}.app`)
  await rename(join(out, 'Electron.app'), bundle)
  await cp(join(dist, 'app'), join(bundle, 'Contents', 'Resources', 'app'), { recursive: true })
  for (const key of ['NSMicrophoneUsageDescription', 'NSCameraUsageDescription', 'NSLocationUsageDescription'])
    spawnSync('plutil', ['-replace', key, '-string', 'A web page asks for it.', join(bundle, 'Contents', 'Info.plist')])
  const signed = spawnSync('codesign', ['--force', '--deep', '--sign', '-', bundle], { encoding: 'utf8' })
  if (signed.status !== 0) throw new Error(signed.stderr)
} else {
  await cp(join(dist, 'app'), join(out, 'resources', 'app'), { recursive: true })
  if (process.platform === 'win32') await rename(join(out, 'electron.exe'), join(out, `${name}.exe`))
  else {
    await writeFile(join(out, name), ['#!/bin/sh', 'exec "$(dirname "$(readlink -f "$0")")/electron" --no-sandbox "$@"', ''].join('\n'))
    await chmod(join(out, name), 0o755)
  }
}
console.log(out)
