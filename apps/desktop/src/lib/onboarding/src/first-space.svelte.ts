import { markSeedSpace, markSeeded, wasSeeded } from '../../seeded/src/api'
import { madeSpace } from '../../spaces/src/api'
import { gate } from './gate.svelte'
import { joinPath } from '../../platform/src/api'
import { viewport } from '../../ui-kit/src/api'
import { WELCOME, WELCOME_NAME, WELCOME_SPACE } from '@orden/contracts'
import { writeIfAbsent } from '../../file-writes/src/api'
import { type Space, workspace } from '../../workspace/src/api'

class FirstSpace {
  private working = false
  async start() {
    if (this.working) return
    this.working = true
    try {
      if (workspace.spaces.length && !gate.owed) return
      const space = workspace.spaces.length ? this.leftOver() : await this.made()
      if (space) await this.arrive(space, gate.owed ? await this.welcome(space) : null)
      if (workspace.spaces.length) gate.open()
    } finally {
      this.working = false
      if (!gate.showing) gate.letGo()
    }
  }
  private async made(): Promise<Space | undefined> {
    if (!(await wasSeeded())) gate.owe()
    return madeSpace(WELCOME_SPACE, (made) => markSeedSpace(made.root))
  }
  private leftOver(): Space | undefined {
    const space = workspace.spaces.find((one) => one.name === WELCOME_SPACE)
    if (space) markSeedSpace(space.root)
    return space
  }
  private async welcome(space: Space): Promise<string> {
    const path = joinPath(space.root, WELCOME_NAME)
    await writeIfAbsent(path, WELCOME)
    await markSeeded()
    await workspace.loadTree()
    return path
  }
  private async arrive(space: Space, note: string | null) {
    if (workspace.activeSpaceId !== space.id) await workspace.showSpace(space.id)
    if (note) await workspace.openFirst(note)
    if (!viewport.drawer) workspace.showPanel('tree')
  }
}
export const firstSpace = new FirstSpace()
