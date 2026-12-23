const HOST = 'http://127.0.0.1:8798'
export async function answersTheTrial(): Promise<void> {
  const mine = Math.random().toString(36).slice(2)
  for (;;) {
    try {
      const asked = (await (await fetch(`${HOST}/next?page=${mine}`)).json()) as { id?: number; js?: string }
      if (asked.id === undefined) continue
      let said: unknown
      try {
        said = { id: asked.id, value: (await (0, eval)(asked.js ?? '')) ?? null }
      } catch (error) {
        said = { id: asked.id, error: String(error) }
      }
      await fetch(`${HOST}/said`, { method: 'POST', body: JSON.stringify(said) })
    } catch {
      await new Promise((done) => setTimeout(done, 300))
    }
  }
}
