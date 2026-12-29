import { readFile } from 'node:fs/promises'

interface Session {
  parentID?: string
  metadata?: { orden?: string }
}
interface Message {
  parts: { callID?: string; state?: { metadata?: { sessionId?: string } } }[]
}
interface Client {
  session: {
    get(of: { path: { id: string } }): Promise<{ data?: Session }>
    messages(of: { path: { id: string } }): Promise<{ data?: Message[] }>
  }
  tool: { ids(): Promise<{ data?: string[] }> }
}
interface Said {
  status?: string
  approval?: string
  error?: string
  message?: string
  result?: { approval?: { answer?: string } }
}
interface Place {
  thread?: string | undefined
  step?: string | undefined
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
  const helperStep = async (parent: string, helper: string): Promise<string | undefined> => {
    const { data } = await client.session.messages({ path: { id: parent } })
    const parts = data?.flatMap((one) => one.parts) ?? []
    return parts.filter((one) => one.state?.metadata?.sessionId === helper).at(-1)?.callID
  }
  const placeOf = async (id: string, step: string | undefined): Promise<Place> => {
    const { data } = await client.session.get({ path: { id } })
    const thread = data?.metadata?.orden
    if (thread || !data?.parentID) return { thread, step }
    return placeOf(data.parentID, await helperStep(data.parentID, id))
  }
  const asksItself = async (tool: string): Promise<boolean> => {
    const { data } = await client.tool.ids()
    return data?.filter((one) => one === tool).length === (known.includes(tool) ? 1 : 0)
  }
  const orden = async (verb: string, args: unknown, place: Place): Promise<Said> => {
    const { port } = JSON.parse(await readFile(endpoint, 'utf8')) as { port: number }
    const said = await fetch(`http://127.0.0.1:${port}/`, {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.ORDEN_MCP_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ verb, args, ...place }),
    })
    return (await said.json()) as Said
  }
  const answerTo = async (id: string, place: Place): Promise<string | undefined> => {
    const { result } = await orden('approval_status', { id }, place)
    const answer = result?.approval?.answer
    if (answer !== 'pending') return answer
    await new Promise((done) => setTimeout(done, LOOKS_EVERY))
    return answerTo(id, place)
  }
  const allowed = async (tool: string, args: unknown, place: Place): Promise<void> => {
    const named = tool.startsWith(OURS) ? tool.slice(OURS.length) : tool
    const ask = () => orden('outside_ask', { tool: named, from: 'OpenCode', args }, place)
    let said = await ask()
    if (said.approval && (await answerTo(said.approval, place)) === 'allowed') said = await ask()
    if (said.status !== 'ok') throw new Error(said.message ?? said.error ?? 'the reader did not allow it')
  }
  return {
    config: (config: { mcp?: Record<string, unknown> }) => {
      config.mcp = server ? { orden: server } : {}
    },
    'tool.execute.before': async (
      { tool, sessionID, callID }: { tool: string; sessionID: string; callID: string },
      { args }: { args: { orden_chat?: string | undefined; orden_step?: string | undefined } },
    ) => {
      const [known, ours] = [await asksItself(tool), tool.startsWith(OURS)]
      if (known && !ours) return
      const place = await placeOf(sessionID, callID)
      if (!known) await allowed(tool, args, place)
      if (ours) Object.assign(args, { orden_chat: place.thread, orden_step: place.step })
    },
  }
}
