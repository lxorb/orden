import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const BUDGETS = join(fileURLToPath(new URL('..', import.meta.url)), 'apps', 'desktop', 'phone-budgets.json')
export const BUILD_GATES = ['apkBytes', 'webBytes']
const shown = (value) => value.toLocaleString('en-US')
const bounded = (budget) => 'most' in budget || 'least' in budget
export function watch(budgets, app, measured) {
  return Object.entries(budgets[app] ?? {})
    .filter(([gate, budget]) => !bounded(budget) && gate in measured)
    .map(([gate, budget]) => {
      const value = measured[gate]
      const reached = Number.isFinite(value) && value <= budget.target
      const said = `${gate} ${shown(value)}, watched and not a gate, target ${shown(budget.target)}${reached ? '' : ' not reached'}`
      return { gate, value, passed: true, reached, said }
    })
}
export function judge(budgets, app, measured) {
  return Object.entries(measured).map(([gate, value]) => {
    const budget = budgets[app]?.[gate]
    if (!budget || !Number.isFinite(value) || !bounded(budget))
      return { gate, value, passed: false, said: `${gate} ${value}: no budget` }
    const floor = 'least' in budget
    const bound = floor ? budget.least : budget.most
    const passed = floor ? value >= bound : value <= bound
    const reached = floor ? value >= budget.target : value <= budget.target
    const said = `${gate} ${shown(value)}, ${floor ? 'at least' : 'at most'} ${shown(bound)} allowed, target ${shown(budget.target)}${reached ? '' : ' not reached'}`
    return { gate, value, passed, reached, said }
  })
}
export function unmeasured(budgets, app, measured) {
  return Object.entries(budgets[app] ?? {})
    .filter(([gate, budget]) => bounded(budget) && !BUILD_GATES.includes(gate) && !(gate in measured))
    .map(([gate]) => ({ gate, passed: false, said: `${gate} not measured this night, so not judged` }))
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [app, ...rest] = process.argv.slice(2)
  const measured = {}
  const watched = {}
  const unwritten = []
  const read = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {})
  const night = rest.includes('--night')
  for (const one of rest) {
    if (one === '--night') continue
    if (one.startsWith('--from=') && !existsSync(one.slice(7))) unwritten.push(one.slice(7))
    if (one.startsWith('--from=')) Object.assign(measured, read(one.slice(7)))
    else if (one.startsWith('--watch=')) Object.assign(watched, read(one.slice(8)))
    else measured[one.split('=')[0]] = Number(one.split('=')[1])
  }
  for (const path of unwritten) console.log(`UNWRITTEN ${app} no gates were written to ${path}`)
  if (!night && unwritten.length) process.exit(1)
  if (!app || (!night && !Object.keys(measured).length)) {
    console.error(
      'usage: node scripts/phone-budget.mjs <app> (<gate>=<number> | --from=<gates.json>)... [--watch=<measured.json>] [--night]',
    )
    process.exit(2)
  }
  const budgets = JSON.parse(readFileSync(BUDGETS, 'utf8'))
  const missed = night ? unmeasured(budgets, app, measured) : []
  const rows = [...judge(budgets, app, measured), ...missed, ...watch(budgets, app, watched)]
  const kind = (row) => (row.passed ? 'ok' : 'value' in row ? 'OVER' : 'UNMEASURED')
  for (const row of rows) console.log(`${kind(row) === 'OVER' ? '::error::' : ''}${kind(row)} ${app} ${row.said}`)
  if (missed.length) console.log(`::error title=${app} not measured::${missed.map((row) => row.gate).join(', ')}`)
  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = rows.map((row) => `| ${app} | ${kind(row).toLowerCase()} | ${row.said} |`)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `| app | | gate |\n|---|---|---|\n${lines.join('\n')}\n`)
  }
  process.exit(rows.every((row) => row.passed) ? 0 : 1)
}
