import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { extname, join } from 'node:path'
import { parseArgs } from 'node:util'

const KINDS = { '.wasm': 'CompiledWasm', '.bin': 'Data', '.html': 'Text', '.txt': 'Text', '.sql': 'Text' }
const { values: asked } = parseArgs({
  options: {
    service: { type: 'string' },
    port: { type: 'string' },
    state: { type: 'string' },
    assets: { type: 'string' },
    upstream: { type: 'string', default: 'nibeditor.com' },
    var: { type: 'string', multiple: true, default: [] },
  },
})
const beside = createRequire(join(asked.service, 'package.json'))
const tool = beside.resolve('wrangler')
const { unstable_getMiniflareWorkerOptions } = beside('wrangler')
const { Log, LogLevel, Miniflare, convertV4MiniflareOptions } = createRequire(tool)('miniflare')

const config = join(asked.service, 'wrangler.jsonc')
const built = join(asked.state, 'built')
execFileSync(
  process.execPath,
  [
    join(tool, '../../bin/wrangler.js'),
    'deploy',
    '--dry-run',
    '--containers-rollout=none',
    '--config',
    config,
    '--assets',
    asked.assets,
    '--outdir',
    built,
  ],
  { cwd: asked.service, stdio: 'inherit' },
)
const carried = readdirSync(built)
  .filter((one) => extname(one) in KINDS)
  .map((path) => ({ type: KINDS[extname(path)], path }))
const { workerOptions, externalWorkers } = unstable_getMiniflareWorkerOptions(config, undefined, {
  overrides: { assets: { directory: asked.assets }, enableContainers: false },
})
const given = Object.fromEntries(
  asked.var.map((one) => [one.slice(0, one.indexOf(':')), one.slice(one.indexOf(':') + 1)]),
)
const server = new Miniflare(
  convertV4MiniflareOptions({
    host: '127.0.0.1',
    port: Number(asked.port),
    upstream: `http://${asked.upstream}`,
    log: new Log(LogLevel.INFO, { prefix: 'worker' }),
    resourcePersistencePath: join(asked.state, 'v3'),
    unsafeTriggerHandlers: true,
    workers: [
      {
        ...workerOptions,
        modulesRules: undefined,
        name: 'nib-sync',
        rootPath: built,
        modules: [{ type: 'ESModule', path: 'entry.js' }, ...carried],
        bindings: { ...workerOptions.bindings, ...given },
      },
      ...externalWorkers,
    ],
  }),
)
await server.ready
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => void server.dispose().then(() => process.exit(0)))
