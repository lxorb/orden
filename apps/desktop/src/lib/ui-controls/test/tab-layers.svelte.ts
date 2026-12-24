class TabLayers {
  shown = $state(true)
  open = $state.raw<readonly string[]>([])
  shut(name: string) {
    this.open = this.open.filter((one) => one !== name)
  }
}
export const tabLayers = new TabLayers()
