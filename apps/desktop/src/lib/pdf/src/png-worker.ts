import { answering } from '../../asking/src/api'

answering(({ picture }: { picture: ImageBitmap }) => {
  const sheet = new OffscreenCanvas(picture.width, picture.height)
  sheet.getContext('2d')?.drawImage(picture, 0, 0)
  picture.close()
  return sheet.convertToBlob({ type: 'image/png' })
})
