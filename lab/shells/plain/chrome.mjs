import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '../../check/serve.mjs'

const { port } = await serve(fileURLToPath(new URL('dist/ui', import.meta.url)))
const home = mkdtempSync(join(tmpdir(), 'lab-plain-'))
const check = process.env.LAB_CHECK ? `?check=${encodeURIComponent(process.env.LAB_CHECK)}` : ''
const chrome = spawn(
  process.argv[2] ?? 'google-chrome',
  [`--user-data-dir=${home}`, '--no-first-run', '--no-default-browser-check', '--no-sandbox', ...(process.env.LAB_WAYLAND ? ['--ozone-platform=wayland'] : []), `--app=http://localhost:${port}/${check}`],
  { stdio: 'inherit' },
)
chrome.on('exit', (code) => process.exit(code ?? 0))
