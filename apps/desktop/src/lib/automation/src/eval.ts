import { links } from '../../link-index/src/api'
import { invoke, saysTook, tried } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { type Invoke, mustTake, portOf, searching, settingsWindow, type Took } from '@orden/contracts'

async function working(path: string): Promise<string | null> {
  const { workingFolder } = await import('../../web-backend/src/api')
  return workingFolder(path)
}
export async function evaluate(code: string): Promise<unknown> {
  const web = portOf('web.scripts')
  const pages = web.ok ? web.value.pages : undefined
  const search = await searching()?.panel()
  return plain(
    await compiled(code)({ workspace, links, search, settings: settingsWindow(), pages, invoke: asked, working }),
  )
}
async function asked(command: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const answer = await (invoke as unknown as Invoke)<Took>(command, args)
  return saysTook(command) ? mustTake(String(args.path), answer) : answer
}
type Script = (orden: Record<string, unknown>) => Promise<unknown>
function compiled(code: string): Script {
  return tried(() => made(`return (async () => (${code}))()`)) ?? made(`return (async () => { ${code} })()`)
}
function made(body: string): Script {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- turning a string into code is the whole verb
  return new Function('orden', body) as Script
}
function plain(value: unknown): unknown {
  const said = tried(() => JSON.stringify(value ?? null))
  return said ? (JSON.parse(said) as unknown) : String(value)
}
