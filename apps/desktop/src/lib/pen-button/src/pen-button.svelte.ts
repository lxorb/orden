import { heardElsewhere, keep, storedText } from '../../platform/src/api'

class HeldButton<Does extends string> {
  does: Does
  constructor(
    private readonly key: string,
    private readonly doesOf: (value: string | null) => Does,
  ) {
    this.does = $state(doesOf(storedText(key)))
    heardElsewhere([key], () => (this.does = doesOf(storedText(key))))
  }
  set(value: string) {
    this.does = this.doesOf(value)
    keep(this.key, this.does)
  }
}
export const penButton = new HeldButton('orden:pen-button', (value) =>
  value === 'lasso' || value === 'hand' || value === 'none' ? value : 'erase',
)
export const middleButton = new HeldButton('orden:middle-button', (value) => (value === 'lasso' ? value : 'hand'))
export const penWidth = new HeldButton('orden:pen-width', (value) => (value === 'screen' ? value : 'page'))
