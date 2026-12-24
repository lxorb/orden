import { spawnSync } from 'node:child_process'
import { copyFileSync } from 'node:fs'
const A = 'apps/desktop/src/lib/ai-chat'
const run = (name, args) => {
  const r = spawnSync('npx', ['vitest', 'run', ...args, '--no-color'], { cwd: 'apps/desktop', encoding: 'utf8', timeout: 600000 })
  const out = (r.stdout ?? '') + (r.stderr ?? '')
  console.log(`V|${name}|${r.status}|` + out.split('\n').filter((l) => /^\s*(Test Files|Tests)/.test(l)).map((l) => l.trim()).join('|'))
  for (const l of out.split('\n').filter((l) => l.startsWith('D|'))) console.log(`V|${name}|  ${l.slice(0, 700)}`)
  const seen = new Set()
  for (const l of out.split('\n').filter((l) => /^\s*FAIL|AssertionError/.test(l))) { const t = l.trim().slice(0, 210); if (!seen.has(t) && seen.size < 10) { seen.add(t); console.log(`V|${name}|  ${t}`) } }
}
const T = 'src/lib/ai-sidebar/src/ChatPanel-trouble.effect.test.ts'
if (process.argv[2] === 'waits') {
  copyFileSync('probe/waiting.ts', A + '/test/waiting.effect.test.ts')
  run('probe as is', ['src/lib/ai-chat/test/waiting.effect.test.ts'])
  copyFileSync('probe/cure.ts', A + '/src/store/waiting.ts')
  run('probe cured', ['src/lib/ai-chat/test/waiting.effect.test.ts'])
} else {
  const many = (name) => { for (let n = 0; n < 6; n++) run(name + n, ['src/lib/ai-sidebar', 'src/lib/ai-chat/src/store']) }
  many('new')
  console.log('V|apply|' + String(spawnSync('git', ['apply', '-R', 'probe/top5.patch'], { encoding: 'utf8' }).stderr))
  many('old')
}
