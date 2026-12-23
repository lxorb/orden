export class InOrder {
  private asked = 0
  private heard = 0
  ask(): () => boolean {
    const mine = ++this.asked
    return () => {
      if (mine < this.heard) return false
      this.heard = mine
      return true
    }
  }
  past() {
    this.heard = ++this.asked
  }
}
