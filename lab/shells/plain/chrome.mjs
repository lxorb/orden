import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '../../check/serve.mjs'

const CHROME = {
  darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  linux: 'google-chrome',
}
const { port } = await serve(fileURLToPath(new URL('dist/ui', import.meta.url)))
const home = mkdtempSync(join(tmpdir(), 'lab-plain-'))
const check = process.env.LAB_CHECK ? `?check=${encodeURIComponent(process.env.LAB_CHECK)}` : ''
const chrome = spawn(
  process.argv[2] ?? CHROME[process.platform],
  [`--user-data-dir=${home}`, '--no-first-run', '--no-default-browser-check', '--no-sandbox', ...(process.env.LAB_WAYLAND ? ['--ozone-platform=wayland'] : []), `--app=http://localhost:${port}/${check}`],
  { stdio: 'inherit' },
)
chrome.on('exit', (code) => process.exit(code ?? 0))
