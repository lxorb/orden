export function oneAtATime<Result>(run: () => Promise<Result>): () => Promise<Result> {
  let running: Promise<Result> | null = null
  let again = false
  const ask = (): Promise<Result> => {
    if (running) {
      again = true
      return running
    }
    running = run().finally(async () => {
      running = null
      if (!again) return
      again = false
      await ask()
    })
    return running
  }
  return ask
}
