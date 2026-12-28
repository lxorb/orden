interface Picks {
  readonly paths: readonly string[]
  has(path: string): boolean
}
export function meant(picks: Picks, here: string | null): string[] {
  return here === null || picks.has(here) ? [...picks.paths] : [here]
}
export class Selection {
  paths = $state<string[]>([])
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- see above
  private readonly held = $derived(new Set(this.paths))
  private anchor: string | null = null
  has(path: string): boolean {
    return this.held.has(path)
  }
  select(path: string) {
    this.paths = [path]
    this.anchor = path
  }
  toggle(path: string) {
    this.paths = this.has(path) ? this.paths.filter((one) => one !== path) : [...this.paths, path]
    this.anchor = path
  }
  range(path: string, order: string[]) {
    const from = this.anchor === null ? -1 : order.indexOf(this.anchor)
    const to = order.indexOf(path)
    if (from < 0 || to < 0) {
      this.select(path)
      return
    }
    this.paths = order.slice(Math.min(from, to), Math.max(from, to) + 1)
  }
  extend(from: string, to: string, order: string[]) {
    if (this.anchor === null || !this.has(from)) this.anchor = from
    this.range(to, order)
  }
  all(order: string[]) {
    this.paths = order
    this.anchor = order[0] ?? null
  }
  clear() {
    this.paths = []
    this.anchor = null
  }
  keepOnly(exists: (path: string) => boolean) {
    if (!this.paths.length) return
    this.paths = this.paths.filter(exists)
  }
  meant(here: string | null): string[] {
    return meant(this, here)
  }
}
function couldHold(path: string): string[] {
  const out: string[] = []
  for (const step of path.matchAll(/[\\/]/g)) out.push(path.slice(0, step.index))
  return out
}
export function outermost(paths: string[]): string[] {
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- read within this call
  const held = new Set(paths)
  return paths.filter((path) => !couldHold(path).some((one) => held.has(one)))
}
