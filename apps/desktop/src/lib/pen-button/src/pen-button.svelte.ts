import { heardElsewhere, keep, storedText } from '../../platform/src/api'

type Does = 'erase' | 'lasso' | 'hand' | 'none'
const KEY = 'orden:pen-button'
const doesOf = (value: string | null): Does =>
  value === 'lasso' || value === 'hand' || value === 'none' ? value : 'erase'
class PenButton {
  does = $state(doesOf(storedText(KEY)))
  constructor() {
    heardElsewhere([KEY], () => (this.does = doesOf(storedText(KEY))))
  }
  set(value: string) {
    this.does = doesOf(value)
    keep(KEY, this.does)
  }
}
export const penButton = new PenButton()
