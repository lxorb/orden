import { Kept, KeptSwitch, stringList } from '../../platform/src/api'
import policy from './data-policy.json'

const SEEN = 'orden:opencode-keeping-seen'
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
interface Known {
  keeps: boolean
  says: string
}
export interface Priced {
  id: string
  cost?: { input: number; output: number }
}
const known: Record<string, Known | undefined> = policy.models
const [year, month, day] = policy.checked.split('-').map(Number)
export const policySource = `OpenCode Zen terms, ${String(day)} ${MONTHS[(month ?? 1) - 1] ?? ''} ${String(year)}`
const free = (model: Priced): boolean =>
  model.cost ? model.cost.input === 0 && model.cost.output === 0 : /(^|-)free$/.test(model.id)
export function keepsOf(provider: string, model: Priced): string | null {
  if (provider !== policy.provider) return null
  const one = known[model.id]
  if (one) return one.keeps ? one.says : null
  return free(model) ? policy.unknown : null
}
class Keeping {
  private readonly shows = new KeptSwitch('orden:opencode-keeping-models', 'true', 'false')
  private readonly kept = new Kept(SEEN, (saved) => stringList(saved) ?? [])
  get shown(): boolean {
    return this.shows.on
  }
  get seen(): string[] {
    return this.kept.value
  }
  show(on: boolean): void {
    this.shows.set(on)
  }
  saw(model: string): void {
    this.kept.change((seen) => (seen.includes(model) ? seen : [...seen, model]))
  }
}
export const keeping = new Keeping()
