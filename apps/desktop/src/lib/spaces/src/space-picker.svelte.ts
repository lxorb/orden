import { askSheet } from '@orden/contracts'
import { openSpaces, type Space } from '../../workspace/src/api'
import { viewport } from '../../ui-kit/src/api'
import { goTo } from './api'

class SpacePicker {
  open = $state(false)
  toggle(): void {
    if (viewport.touch) {
      openSpaces()
      return
    }
    if (this.open) {
      this.dismiss()
      return
    }
    void askSheet('space-picker')
    this.open = true
  }
  choose(space: Space): void {
    this.dismiss()
    goTo(space)
  }
  dismiss(): void {
    this.open = false
  }
}
export const spacePicker = new SpacePicker()
