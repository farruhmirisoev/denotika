/** Square-crops and downsizes a picked photo on the device before upload, so a
 * 12 MP camera shot becomes a ~20–40 kB WebP (JPEG where WebP encode is missing). */
export async function prepareAvatar(file: File, size = 320): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('INVALID_IMAGE')
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('INVALID_IMAGE'))
      el.src = url
    })
    const side = Math.min(img.naturalWidth, img.naturalHeight)
    if (!side) throw new Error('INVALID_IMAGE')
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('INVALID_IMAGE')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size)
    const encode = (type: string, quality: number) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality))
    const webp = await encode('image/webp', 0.82)
    if (webp && webp.type === 'image/webp') return webp
    const jpeg = await encode('image/jpeg', 0.85)
    if (!jpeg) throw new Error('INVALID_IMAGE')
    return jpeg
  } finally {
    URL.revokeObjectURL(url)
  }
}
