import { ApiError } from './http.ts'

export const AVATAR_BUCKET = 'student-avatars'
export const AVATAR_MAX_BYTES = 262144
export const AVATAR_URL_TTL = 3600

/** Identifies the image by its magic bytes; the declared content-type is not trusted. */
export function sniffImage(bytes: Uint8Array): 'image/webp' | 'image/jpeg' | 'image/png' | null {
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png'
  return null
}

const EXT = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' } as const

/** Versioned path so a new photo never hits a stale cached signed URL. */
export function avatarPath(coach: string, student: string, mime: keyof typeof EXT, now = Date.now()): string {
  return `${coach}/${student}/${now}.${EXT[mime]}`
}

export async function readImage(request: Request): Promise<{ bytes: Uint8Array; mime: keyof typeof EXT }> {
  const declared = Number(request.headers.get('content-length') ?? 0)
  if (declared > AVATAR_MAX_BYTES) throw new ApiError('IMAGE_TOO_LARGE', 413)
  const reader = request.body?.getReader()
  if (!reader) throw new ApiError('INVALID_BODY')
  const chunks: Uint8Array[] = []
  let length = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    length += value.length
    if (length > AVATAR_MAX_BYTES) { await reader.cancel(); throw new ApiError('IMAGE_TOO_LARGE', 413) }
    chunks.push(value)
  }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
  const mime = sniffImage(bytes)
  if (!mime) throw new ApiError('INVALID_IMAGE', 415)
  return { bytes, mime }
}
