import { providePort, workspaceView } from '@orden/contracts'

interface Role {
  role: 'read' | 'owner'
  shared: true
}
export class SpaceRoles {
  private readonly roles = new Map<string, Role>()
  private given = workspaceView()
  add = (...roots: string[]): void => this.give(roots, 'read')
  share = (...roots: string[]): void => this.give(roots, 'owner')
  clear(): void {
    if (this.roles.size) providePort('workspace.view', this.given)
    this.roles.clear()
    this.keep()
  }
  private give(roots: readonly string[], role: Role['role']): void {
    if (!this.roles.size) {
      const view = (this.given = workspaceView())
      const named = () => [...this.roles.keys()].filter((root) => !view.spaces.some((one) => one.root === root))
      const spaces = () => [...named().map((root) => ({ id: root, name: root, root })), ...view.spaces]
      providePort('workspace.view', Object.create(view, { spaces: { get: spaces } }) as typeof view)
    }
    for (const root of roots) this.roles.set(root, { role, shared: true })
    this.keep()
  }
  private keep(): void {
    localStorage.setItem('orden:space-roles', JSON.stringify(Object.fromEntries(this.roles)))
  }
}
