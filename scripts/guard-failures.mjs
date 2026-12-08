import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'

const said = (errors) =>
  (errors ?? []).map((one) => [one.message ?? String(one), one.diff].filter(Boolean).join('\n')).join('\n')
const oneLine = (words) => words.replace(/\s+/g, ' ').trim()

export function failuresOf(modules, unhandled) {
  const found = []
  for (const module of modules) {
    const file = module.relativeModuleId
    const add = (name, errors) => {
      found.push({ file, at: oneLine(`${file} [${module.project.name}] > ${name}`), why: said(errors) })
    }
    const before = found.length
    if (module.errors().length) add('(the file itself)', module.errors())
    for (const suite of module.children.allSuites())
      if (suite.errors().length) add(`${suite.fullName} (around its tests)`, suite.errors())
    for (const one of module.children.allTests())
      if (one.result().state === 'failed') add(one.fullName, one.result().errors)
    if (found.length === before && !['passed', 'skipped'].includes(module.state())) add('(the file did not finish)', [])
  }
  for (const one of unhandled) {
    const why = said([one])
    found.push({ file: '', at: oneLine(`(outside any test) ${why.split('\n')[0]}`), why })
  }
  return found
}

const received = (one) =>
  stripVTControlCharacters(one.why)
    .split('\n')
    .filter((line) => line.startsWith('+ ') && line !== '+ Received')
    .map((line) => line.slice(1).trim())
const masked = (line) => line.replace(/\/tmp\/[^\s'"]+/g, '/tmp').replace(/\d+/g, '0')

export function compare(here, base) {
  const left = [...base]
  const told = { fresh: [], old: [], more: [] }
  for (const one of here) {
    const at = left.findIndex((held) => held.at === one.at)
    if (at < 0) {
      told.fresh.push(one)
      continue
    }
    const known = new Set(received(left.splice(at, 1)[0]).map(masked))
    const lines = received(one).filter((line) => !known.has(masked(line)))
    if (lines.length) told.more.push({ ...one, lines })
    else told.old.push(one)
  }
  return told
}

export default class {
  onTestRunEnd(modules, unhandled) {
    writeFileSync(process.env.GUARD_FAILURES, JSON.stringify(failuresOf(modules, unhandled)))
  }
}

function landcheck(asked) {
  const desktop = join(process.cwd(), 'apps/desktop')
  const base = process.env.BASE_SHA
  const annotate = (kind, title, words) => {
    const escaped = words.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')
    console.log(`::${kind} title=${title}::${escaped}`)
  }
  const names = (failures) => failures.map((one) => one.at).join('\n')
  const guards = (files, name, stdio) => {
    const out = join(process.env.RUNNER_TEMP, `${name}.json`)
    rmSync(out, { force: true })
    const args = ['exec', 'vitest', 'run', ...files, '--reporter=default', `--reporter=${import.meta.filename}`]
    const ran = spawnSync('pnpm', args, {
      cwd: desktop,
      stdio,
      encoding: 'utf8',
      maxBuffer: 1 << 28,
      env: { ...process.env, GUARD_FAILURES: out },
    })
    const failures = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null
    return { passed: ran.status === 0, failures, words: `${ran.stdout ?? ''}${ran.stderr ?? ''}` }
  }

  const all = readdirSync(join(desktop, 'test')).filter((one) => one.endsWith('.test.ts'))
  const chosen = asked.length ? asked : all.map((one) => `test/${one}`)
  const here = guards(asked[0] === '--all' ? [] : chosen, 'here', 'inherit')
  if (here.passed) return 0
  if (!here.failures?.length) {
    annotate('error', 'Tests failed', 'The run failed without naming a failing test; see the log above.')
    return 1
  }
  const files = [...new Set(here.failures.map((one) => one.file).filter(Boolean))]
  console.log(
    `Failed here:\n${names(here.failures)}\nRunning those files on the base ${base} to tell new failures from old ones.`,
  )
  let told = { fresh: here.failures, old: [], more: [] }
  if (files.length) {
    try {
      const git = (...args) => execFileSync('git', args, { stdio: 'inherit' })
      git('fetch', '-q', '--depth=1', 'origin', base)
      git('checkout', '-q', '--force', '--detach', base)
      git('clean', '-ffdxq')
      execFileSync('pnpm', ['install', '--frozen-lockfile', '--reporter=silent'], { stdio: 'inherit' })
    } catch (error) {
      annotate(
        'error',
        'Guards not compared',
        `The base ${base} could not be set up, so no failure counts as an old one.\n${error.message}\n${names(here.failures)}`,
      )
      return 1
    }
    const old = guards(files, 'base', 'pipe')
    if (!old.failures) {
      console.log(old.words)
      annotate(
        'error',
        'Guards not compared',
        `The guards did not run on the base ${base}, so no failure counts as an old one.\n${names(here.failures)}`,
      )
      return 1
    }
    told = compare(here.failures, old.failures)
  }
  if (told.old.length) annotate('warning', 'Guards already failing on the base', names(told.old))
  if (told.more.length) {
    const words = told.more.map((one) => [one.at, ...one.lines.map((line) => `  ${line}`)].join('\n')).join('\n')
    annotate('error', 'Guards already failing on the base that find more here', words)
  }
  if (told.fresh.length) annotate('error', 'Guards this change breaks', names(told.fresh))
  if (told.fresh.length || told.more.length) return 1
  console.log('Every failing guard fails on the base too; not this change.')
  return 0
}

if (process.argv[2] === 'landcheck') process.exitCode = landcheck(process.argv.slice(3))
