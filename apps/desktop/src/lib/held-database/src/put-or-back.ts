export async function putOrBack<Row>(
  put: () => Promise<unknown>,
  rows: () => Promise<readonly Row[]>,
  back: (onDisk: readonly Row[]) => void,
): Promise<void> {
  try {
    await put()
  } catch (error) {
    back(await rows())
    throw error
  }
}
