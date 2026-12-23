export type Naming =
  | { readonly what: 'new chat'; readonly folder: string; readonly category: string | null }
  | { readonly what: 'new category'; readonly space: string | null }
  | { readonly what: 'chat' | 'category'; readonly id: string; readonly was: string }
class ChatsView {
  naming = $state.raw<Naming | null>(null)
  jump = $state.raw<{ readonly path: string; readonly message: string } | null>(null)
  query = $state('')
}
export const chatsView = new ChatsView()
