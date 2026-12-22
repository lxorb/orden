import { isRecord, isString, Kept } from '../../platform/src/api'
import { SEARCH } from '@orden/scan/typed'
import { engineById, engineHome, isEngineAddress } from '@orden/scan/engines'

export const CUSTOM = 'custom'
interface Choice {
  id: string
  custom: string
}
const FIRST: Choice = { id: 'google', custom: '' }
function read(kept: unknown): Choice | null {
  if (!isRecord(kept)) return null
  const custom = isString(kept.custom) && isEngineAddress(kept.custom) ? kept.custom.trim() : ''
  const id = isString(kept.id) ? kept.id : 'google'
  if (id === CUSTOM) return custom ? { id, custom } : { id: 'google', custom }
  return { id: engineById(id) ? id : 'google', custom }
}
class SearchEngine {
  private readonly kept = new Kept('orden:search-engine', read)
  private get choice(): Choice {
    return this.kept.value ?? FIRST
  }
  get chosen(): boolean {
    return this.kept.value !== null
  }
  get id(): string {
    return this.choice.id
  }
  get custom(): string {
    return this.choice.custom
  }
  get url(): string {
    if (this.choice.id === CUSTOM) return this.choice.custom || SEARCH
    return engineById(this.choice.id)?.url ?? SEARCH
  }
  get home(): string {
    return engineHome(this.url)
  }
  choose(id: string) {
    if (id === CUSTOM ? !this.choice.custom : !engineById(id)) return
    this.kept.change((choice) => ({ ...(choice ?? FIRST), id }))
  }
  setCustom(url: string): boolean {
    if (!isEngineAddress(url)) return false
    this.kept.change(() => ({ id: CUSTOM, custom: url.trim() }))
    return true
  }
}
export const searchEngine = new SearchEngine()
