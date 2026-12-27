export interface ChatLead {
  readonly to: 'chat'
  readonly as: string
  readonly chat: string
  readonly message: string
  readonly replied?: ChatReplied
}
export interface ChatReplied {
  readonly seq: number
  readonly parent?: string
}
export type NoticeLead =
  | ChatLead
  | { readonly to: 'agent'; readonly agent: string; readonly question?: string; readonly approval?: string }
  | { readonly to: 'note'; readonly path: string }
  | { readonly to: 'tab'; readonly tab: string }
  | { readonly to: 'todos' }
interface NoticesPort {
  open(lead: NoticeLead): void
  reply(lead: NoticeLead, words: string, id: string): Promise<boolean>
}
export interface NoticePorts {
  readonly notices: NoticesPort
}
