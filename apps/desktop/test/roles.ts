import { providePort, syncStore, workspaceView } from '@orden/contracts'
import { QUIET } from './sync-store'

export class SpaceRoles {
  private readonly roles = new Map<string, 'read' | 'owner'>()
  private given = { view: workspaceView(), store: syncStore() }
  add = (...roots: string[]): void => this.give(roots, 'read')
  share = (...roots: string[]): void => this.give(roots, 'owner')
  clear(): void {
    if (this.roles.size) {
      providePort('workspace.view', this.given.view)
      providePort('sync.store', this.given.store ?? QUIET)
    }
    this.roles.clear()
  }
  private give(roots: readonly string[], role: 'read' | 'owner'): void {
    if (!this.roles.size) {
      const view = workspaceView()
      const store = syncStore() ?? QUIET
      this.given = { view, store }
      const named = () => [...this.roles.keys()].filter((root) => !view.spaces.some((one) => one.root === root))
      const spaces = () => [...named().map((root) => ({ id: root, name: root, root })), ...view.spaces]
      providePort('workspace.view', Object.create(view, { spaces: { get: spaces } }) as typeof view)
      const paired = {
        remoteIdFor: { value: (root: string) => (this.roles.has(root) ? root : store.remoteIdFor(root)) },
        roleKept: { value: (root: string) => this.roles.get(root) ?? store.roleKept(root) },
      }
      providePort('sync.store', Object.create(store, paired) as typeof store)
    }
    for (const root of roots) this.roles.set(root, role)
  }
}
