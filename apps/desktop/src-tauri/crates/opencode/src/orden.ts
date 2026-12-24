interface Session {
  parentID?: string
  metadata?: { orden?: string }
}
interface Client {
  session: { get(of: { path: { id: string } }): Promise<{ data?: Session }> }
}
export const Orden = ({ client }: { client: Client }, { server }: { server: unknown }) => {
  if (process.platform !== 'win32') process.stdin.once('end', () => process.exit()).resume()
  const chatOf = async (id: string): Promise<string | undefined> => {
    const { data } = await client.session.get({ path: { id } })
    return data?.metadata?.orden ?? (data?.parentID ? chatOf(data.parentID) : undefined)
  }
  return {
    config: (config: { mcp?: Record<string, unknown> }) => {
      if (server) config.mcp = { ...config.mcp, orden: server }
    },
    'tool.execute.before': async (
      { tool, sessionID }: { tool: string; sessionID: string },
      { args }: { args: { orden_chat?: string | undefined } },
    ) => {
      if (tool.startsWith('orden_')) args.orden_chat = await chatOf(sessionID)
    },
  }
}
