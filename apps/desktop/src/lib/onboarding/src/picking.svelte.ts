import type { Brand } from './catalog'
import { matching, typedName } from './flow'

const MAIN = 4
const UNLISTED = 'unlisted'
export class Picking<One extends Brand> {
  others = $state(false)
  id = $state<string | null>(null)
  query = $state('')
  readonly main: readonly One[]
  private readonly all: readonly One[]
  constructor(all: readonly One[], before: string | null = null) {
    this.all = all
    this.main = all.slice(0, MAIN)
    const [id = null, name = ''] = before?.split(`${UNLISTED}:`) ?? []
    this.id = name ? UNLISTED : id
    this.query = name
    this.others = before !== null && !this.main.some((one) => one.id === before)
  }
  get found(): readonly One[] {
    return matching(this.all, this.query)
  }
  get asked(): Brand | null {
    const name = typedName(this.query)
    return name && !this.found.length ? { id: UNLISTED, name, icon: null, colour: null } : null
  }
  get known(): One | null {
    return this.all.find((one) => one.id === this.id) ?? null
  }
  get brand(): Brand | null {
    return this.known ?? (this.asked?.id === this.id ? this.asked : null)
  }
  get choice(): string | null {
    return this.id === UNLISTED ? `${UNLISTED}:${this.query}` : this.id
  }
  take = (id: string) => (this.id = id)
  turn(others: boolean) {
    this.others = others
    this.id = null
    this.query = ''
  }
}
