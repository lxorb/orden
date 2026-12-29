import { readFile } from 'node:fs/promises'

interface Session {
  parentID?: string
  metadata?: { orden?: string }
}
interface Client {
  session: { get(of: { path: { id: string } }): Promise<{ data?: Session }> }
  tool: { ids(): Promise<{ data?: string[] }> }
}
interface Said {
  status?: string
  approval?: string
  error?: string
  message?: string
  result?: { approval?: { answer?: string } }
}
interface Options {
  server: unknown
  endpoint: string
  known: string[]
}
const LOOKS_EVERY = 500
const OURS = 'orden_'
export const Orden = ({ client }: { client: Client }, { server, endpoint, known }: Options) => {
  if (process.platform !== 'win32') process.stdin.once('end', () => process.exit()).resume()
  const chatOf = async (id: string): Promise<string | undefined> => {
    const { data } = await client.session.get({ path: { id } })
    return data?.metadata?.orden ?? (data?.parentID ? chatOf(data.parentID) : undefined)
  }
  const asksItself = async (tool: string): Promise<boolean> => {
    const { data } = await client.tool.ids()
    return data?.filter((one) => one === tool).length === (known.includes(tool) ? 1 : 0)
  }
  const orden = async (verb: string, args: unknown, thread: string | undefined): Promise<Said> => {
    const { port } = JSON.parse(await readFile(endpoint, 'utf8')) as { port: number }
    const said = await fetch(`http://127.0.0.1:${port}/`, {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.ORDEN_MCP_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ verb, args, thread }),
    })
    return (await said.json()) as Said
  }
  const answerTo = async (id: string, chat: string | undefined): Promise<string | undefined> => {
    const { result } = await orden('approval_status', { id }, chat)
    const answer = result?.approval?.answer
    if (answer !== 'pending') return answer
    await new Promise((done) => setTimeout(done, LOOKS_EVERY))
    return answerTo(id, chat)
  }
  const allowed = async (tool: string, args: unknown, chat: string | undefined): Promise<void> => {
    const named = tool.startsWith(OURS) ? tool.slice(OURS.length) : tool
    const ask = () => orden('outside_ask', { tool: named, from: 'OpenCode', args }, chat)
    let said = await ask()
    if (said.approval && (await answerTo(said.approval, chat)) === 'allowed') said = await ask()
    if (said.status !== 'ok') throw new Error(said.message ?? said.error ?? 'the reader did not allow it')
  }
  return {
    config: (config: { mcp?: Record<string, unknown> }) => {
      config.mcp = server ? { orden: server } : {}
    },
    'tool.execute.before': async (
      { tool, sessionID }: { tool: string; sessionID: string },
      { args }: { args: { orden_chat?: string | undefined } },
    ) => {
      if (!(await asksItself(tool))) await allowed(tool, args, await chatOf(sessionID))
      if (tool.startsWith(OURS)) args.orden_chat = await chatOf(sessionID)
    },
  }
}
