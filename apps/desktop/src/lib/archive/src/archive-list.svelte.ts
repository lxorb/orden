import { KeptSwitch } from '../../platform/src/api'

class ArchiveList {
  private readonly out = new KeptSwitch('orden:archive-open', '1', '0')
  unfolded = $state<string[]>([])
  showing = $state<string | null>(null)
  get open(): boolean {
    return this.out.on
  }
  toggle() {
    this.out.set(!this.open)
  }
  show(path: string | null = null) {
    this.out.set(true)
    this.showing = path
  }
  isUnfolded(path: string): boolean {
    return this.unfolded.includes(path)
  }
  unfold(path: string) {
    this.unfolded = this.isUnfolded(path) ? this.unfolded.filter((one) => one !== path) : [...this.unfolded, path]
  }
}
export const archiveList = new ArchiveList()
