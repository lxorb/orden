export async function closeItself(tab: string, opener?: string): Promise<void> {
  const { workspace } = await import('../../workspace/src/api')
  const back = workspace.activeTabId === tab && workspace.tabs.find((one) => one.id === opener)
  if (back) workspace.activate(back.id)
  workspace.close(tab)
}
