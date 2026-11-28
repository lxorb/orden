export const CORE_FLAGS = ['--background', '--quick-add', '--stop-agents']
export const CORE_PREFIXES = ['--activation-token=']
export const LINK_FLAG = '--url'
const TOKEN = 'XDG_ACTIVATION_TOKEN'
export interface Split {
  shell: string[]
  core: string[]
}
function theCores(one: string): boolean {
  return !one.startsWith('-') || CORE_FLAGS.includes(one) || CORE_PREFIXES.some((prefix) => one.startsWith(prefix))
}
export function split(argv: readonly string[], defaultApp: boolean): Split {
  const given = argv.slice(1)
  const app = defaultApp ? given.findIndex((one) => !one.startsWith('-')) : -1
  const shell: string[] = []
  const core: string[] = []
  for (const [at, one] of given.entries()) {
    if (at === app) shell.push(one)
    else if (one === LINK_FLAG) {
      core.push(...given.slice(at))
      break
    } else if (theCores(one)) core.push(one)
    else shell.push(one)
  }
  return { shell, core }
}
export interface Launch {
  argv: string[]
  cwd: string
}
export function launchOf(argv: readonly string[], defaultApp: boolean, env: NodeJS.ProcessEnv, cwd: string): Launch {
  const token = env[TOKEN]
  const core = split(argv, defaultApp).core
  return { argv: [argv[0] ?? '', ...core, ...(token ? [`${CORE_PREFIXES[0]}${token}`] : [])], cwd }
}
export function heardLaunch(data: unknown, argv: readonly string[], cwd: string, defaultApp: boolean): Launch {
  if (typeof data === 'object' && data !== null) {
    const said = data as Partial<Record<keyof Launch, unknown>>
    if (Array.isArray(said.argv) && said.argv.every((one) => typeof one === 'string') && typeof said.cwd === 'string')
      return { argv: said.argv, cwd: said.cwd }
  }
  return { argv: [argv[0] ?? '', ...split(argv, defaultApp).core], cwd }
}
