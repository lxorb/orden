interface Session {
  parentID?: string
  metadata?: { orden?: string }
}
interface Client {
  session: { get(of: { path: { id: string } }): Promise<{ data?: Session }> }
}
export const Orden = ({ client }: { client: Client }) => {
  const chatOf = async (id: string): Promise<string | undefined> => {
    const { data } = await client.session.get({ path: { id } })
    return data?.metadata?.orden ?? (data?.parentID ? chatOf(data.parentID) : undefined)
  }
  return {
    'tool.execute.before': async (
      { tool, sessionID }: { tool: string; sessionID: string },
      { args }: { args: { orden_chat?: string | undefined } },
    ) => {
      if (tool.startsWith('orden_')) args.orden_chat = await chatOf(sessionID)
    },
  }
}
