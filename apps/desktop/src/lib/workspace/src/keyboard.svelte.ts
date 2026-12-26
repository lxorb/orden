import { untrack } from 'svelte'
import { IN_A_PAGE, isDesktop, keyboardFor } from '../../platform/src/api'
import { frontTakes, letFieldGo } from '../../ui-kit/src/api'
import { workspace } from './workspace.svelte'

export function pageInFront(tab = workspace.active): string | null {
  return isDesktop && tab?.kind === 'web' && !workspace.isNewTab(tab) ? tab.id : null
}
class Keyboard {
  private app = $state(false)
  private readonly choice = $derived({
    chosen: workspace.panes.chosen,
    front: pageInFront(workspace.tabById(workspace.panes.keyed.activeTabId)),
  })
  constructor() {
    $effect.root(() => {
      $effect(() => {
        const { front } = this.choice
        if (front !== null) frontTakes({ focus: () => untrack(() => this.letGo()) })
      })
      $effect(() => {
        const page = this.app ? null : this.choice.front
        document.documentElement.toggleAttribute(IN_A_PAGE, page !== null)
        keyboardFor(page)
      })
    })
  }
  private letGo() {
    this.app = false
    letFieldGo()
  }
  inApp(has: boolean) {
    this.app = has
  }
}
export const keyboard = new Keyboard()
