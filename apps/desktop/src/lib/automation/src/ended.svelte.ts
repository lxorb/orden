export function ended(work: { readonly running: boolean }): Promise<void> {
  return new Promise((done) => {
    const stop = $effect.root(() => {
      $effect(() => {
        if (work.running) return
        done()
        stop()
      })
    })
  })
}
