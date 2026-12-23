self.onmessage = (event: MessageEvent<{ id: number; picture: ImageBitmap }>) => {
  const { id, picture } = event.data
  const sheet = new OffscreenCanvas(picture.width, picture.height)
  sheet.getContext('2d')?.drawImage(picture, 0, 0)
  picture.close()
  sheet.convertToBlob({ type: 'image/png' }).then(
    (image) => self.postMessage({ id, image }),
    () => self.postMessage({ id, image: null }),
  )
}
