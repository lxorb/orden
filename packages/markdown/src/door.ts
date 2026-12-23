const AGAIN_AFTER = 800
export function door<T>(load: () => Promise<T>, again: (error: unknown) => boolean = () => true): () => Promise<T> {
  let asked: Promise<T> | null = null
  return () => {
    if (asked) return asked
    const fetching = attempt(load).catch(async (error: unknown) => {
      if (!again(error)) throw error
      await new Promise((resolve) => setTimeout(resolve, AGAIN_AFTER))
      return attempt(load)
    })
    asked = fetching
    fetching.catch(() => {
      asked = null
    })
    return fetching
  }
}
const attempt = <T>(load: () => Promise<T>): Promise<T> => new Promise<T>((resolve) => resolve(load()))
