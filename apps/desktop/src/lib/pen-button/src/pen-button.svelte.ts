import { KeptText, type StoredKey } from '../../platform/src/api'

class HeldButton<Does extends string> {
  private readonly kept: KeptText<Does>
  constructor(
    key: StoredKey,
    private readonly doesOf: (value: string | null) => Does,
  ) {
    this.kept = new KeptText(key, doesOf)
  }
  get does(): Does {
    return this.kept.value
  }
  set(value: string) {
    this.kept.change(() => this.doesOf(value))
  }
}
export const penButton = new HeldButton('orden:pen-button', (value) =>
  value === 'lasso' || value === 'hand' || value === 'none' ? value : 'erase',
)
export const middleButton = new HeldButton('orden:middle-button', (value) => (value === 'lasso' ? value : 'hand'))
export const penWidth = new HeldButton('orden:pen-width', (value) => (value === 'screen' ? value : 'page'))
