export function arrived<T>(
  work: Promise<T>,
  take: (found: T) => void,
  failed: (error: unknown) => void = (error) => {
    throw error
  },
): () => void {
  let current = true
  void work.then(
    (found) => {
      if (current) take(found)
    },
    (error: unknown) => {
      if (current) failed(error)
    },
  )
  return () => {
    current = false
  }
}
