class ChatsView {
  naming = $state<string | null>(null)
  renaming = $state<string | null>(null)
  category = $state<string | null>(null)
  namingCategory = $state(false)
  renamingCategory = $state<string | null>(null)
  jump = $state.raw<{ readonly path: string; readonly message: string } | null>(null)
  query = $state('')
}
export const chatsView = new ChatsView()
