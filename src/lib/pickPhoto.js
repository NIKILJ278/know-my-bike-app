import { Camera, CameraResultType, CameraSource } from '@capacitor/camera'
import { Capacitor } from '@capacitor/core'

const MAX_SIDE = 2000

/**
 * Redraws a photo as a plain JPEG. Phone photos carry hidden details,
 * including where they were taken, and none of that survives this. It also
 * keeps uploads small.
 */
async function withoutHiddenDetails(file) {
  let bitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw Object.assign(new Error("This photo can't be opened. Try a JPG or PNG."), { code: 'unreadable-photo' })
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88))
  return new File([blob], 'photo.jpg', { type: 'image/jpeg' })
}

/**
 * Lets the rider take or choose a photo. Rejects if they cancel; an error
 * with a `code` is a real problem to show them.
 */
export async function pickPhoto(options) {
  return withoutHiddenDetails(await takeOrChoose(options))
}

/**
 * Opens the device's native "Take Photo / Choose from Gallery" prompt on
 * Android/iOS (requesting camera/photos permission the first time it's
 * used), and falls back to a plain <input type="file"> when running in a
 * regular browser (e.g. local dev, or the web preview).
 *
 * Resolves to a File object either way, so callers can upload it to
 * Supabase storage without caring which path was taken.
 */
async function takeOrChoose({ allowCamera = true } = {}) {
  if (Capacitor.isNativePlatform()) {
    const photo = await Camera.getPhoto({
      quality: 82,
      resultType: CameraResultType.Uri,
      source: allowCamera ? CameraSource.Prompt : CameraSource.Photos,
      promptLabelHeader: 'Add a photo',
      promptLabelPhoto: 'Choose from Gallery',
      promptLabelPicture: 'Take Photo',
    })
    const res = await fetch(photo.webPath)
    const blob = await res.blob()
    const ext = (photo.format || 'jpg').toLowerCase()
    return new File([blob], `photo-${Date.now()}.${ext}`, { type: blob.type || `image/${ext}` })
  }

  // Browser fallback — triggers the OS file picker via a hidden input.
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    // Safari can drop the result of an input that isn't on the page.
    input.style.display = 'none'
    document.body.appendChild(input)
    input.onchange = () => {
      const file = input.files?.[0]
      input.remove()
      file ? resolve(file) : reject(new Error('No photo selected'))
    }
    input.oncancel = () => { input.remove(); reject(new Error('No photo selected')) }
    input.click()
  })
}
