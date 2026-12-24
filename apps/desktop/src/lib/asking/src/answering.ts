export function answering(answer: (asked: never) => unknown): void {
  self.onmessage = ({ data }: MessageEvent<{ id?: number }>) => {
    const { id } = data
    void Promise.resolve(data as never)
      .then(answer)
      .then((said) => self.postMessage({ id, answer: said }, { transfer: said instanceof ImageBitmap ? [said] : [] }))
      .catch(() => self.postMessage({ id, answer: null }))
  }
}
