export async function closeItself(tab: string, opener: string): Promise<void> {
  const { workspace } = await import('../../workspace/src/api')
  if (workspace.tabs.some((one) => one.id === opener)) workspace.activate(opener)
  workspace.close(tab)
}
