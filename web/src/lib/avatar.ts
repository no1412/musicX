const MAX_UPLOAD_BYTES = 5 * 1024 * 1024
const AVATAR_SIZE = 256
const PLAYLIST_COVER_SIZE = 512
const MAX_DATA_URL_LENGTH = 700_000

async function fileToJpegDataUrl(file: File, size: number, tooLargeMessage: string): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
    throw new Error('请选择 PNG、JPG 或 WebP 格式的图片')
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('图片文件不能超过 5 MB')
  }
  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('无法读取这张图片，请换一张试试'))
      el.src = objectUrl
    })
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('当前浏览器不支持图片处理')
    const side = Math.min(img.naturalWidth, img.naturalHeight)
    if (!side) throw new Error('图片尺寸无效')
    const sx = (img.naturalWidth - side) / 2
    const sy = (img.naturalHeight - side) / 2
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.86)
    if (dataUrl.length > MAX_DATA_URL_LENGTH) {
      throw new Error(tooLargeMessage)
    }
    return dataUrl
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

/**
 * Validates a user-selected image and converts it into a square 256px JPEG data URL
 * suitable for storing in users.avatar (kept well below the server's 512 KB limit).
 */
export function fileToAvatarDataUrl(file: File): Promise<string> {
  return fileToJpegDataUrl(file, AVATAR_SIZE, '处理后的头像仍然过大，请换一张更小的图片')
}

/**
 * Converts a cover image into a square 512px JPEG data URL for playlists.cover_image.
 */
export function fileToPlaylistCoverDataUrl(file: File): Promise<string> {
  return fileToJpegDataUrl(file, PLAYLIST_COVER_SIZE, '处理后的封面仍然过大，请换一张更小的图片')
}
