/**
 * Screen capture in the browser. getDisplayMedia is the whole trick: the user picks a screen,
 * window or tab, we grab one frame into a canvas, and everything after that is pixels.
 * Devices without it (phones, locked-down browsers) fall back to uploading an image.
 */
import { fitSize } from '../shared/selection'

export interface Frame {
  /** Full frame, JPEG data URL. */
  image: string
  width: number
  height: number
}

const MAX_SIDE = 1600

export function canShareScreen(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function'
}

/** One frame of the screen or window the user picks, or null if they cancel. */
export async function captureScreen(): Promise<Frame | null> {
  if (!canShareScreen()) throw new Error('This browser cannot share a screen. Upload an image instead.')
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: 15 },
    audio: false
  })
  try {
    const video = document.createElement('video')
    video.srcObject = stream
    video.muted = true
    video.playsInline = true
    await video.play()
    // A shared tab can report its size a moment after the first frame arrives.
    for (let i = 0; i < 20 && (video.videoWidth === 0 || video.videoHeight === 0); i++) {
      await new Promise((r) => setTimeout(r, 50))
    }
    await new Promise((r) => requestAnimationFrame(() => r(null)))
    if (!video.videoWidth || !video.videoHeight) throw new Error('The screen shared no frames.')
    return fromVideo(video, video.videoWidth, video.videoHeight)
  } finally {
    for (const track of stream.getTracks()) track.stop()
  }
}

function fromVideo(video: HTMLVideoElement, width: number, height: number): Frame {
  const size = fitSize(width, height, MAX_SIDE)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser cannot draw to a canvas.')
  ctx.drawImage(video, 0, 0, size.width, size.height)
  return { image: canvas.toDataURL('image/jpeg', 0.85), width: size.width, height: size.height }
}

/** An image the user picked from disk, as a frame (the no-capture fallback). */
export async function frameFromFile(file: File): Promise<Frame> {
  const bitmap = await createImageBitmap(file)
  const size = fitSize(bitmap.width, bitmap.height, MAX_SIDE)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser cannot draw to a canvas.')
  ctx.drawImage(bitmap, 0, 0, size.width, size.height)
  bitmap.close()
  return { image: canvas.toDataURL('image/jpeg', 0.85), width: size.width, height: size.height }
}

export interface Crop {
  image: string
  width: number
  height: number
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('could not load the frame'))
    img.src = src
  })
}

/** The selection, cut out of the frame at (up to) full resolution. */
export async function cropFrame(frame: Frame, rect: { x: number; y: number; width: number; height: number }): Promise<Crop> {
  const img = await loadImage(frame.image)
  const sx = img.naturalWidth / frame.width
  const sy = img.naturalHeight / frame.height
  const x = Math.max(0, Math.floor(rect.x * sx))
  const y = Math.max(0, Math.floor(rect.y * sy))
  const width = Math.min(img.naturalWidth - x, Math.max(1, Math.round(rect.width * sx)))
  const height = Math.min(img.naturalHeight - y, Math.max(1, Math.round(rect.height * sy)))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser cannot draw to a canvas.')
  ctx.drawImage(img, x, y, width, height, 0, 0, width, height)
  return { image: canvas.toDataURL('image/jpeg', 0.9), width, height }
}

/** A small JPEG of a data-URL image, for gallery cards and saved lessons. */
export async function thumbnail(image: string, maxWidth = 640): Promise<string> {
  const img = await loadImage(image)
  const scale = Math.min(1, maxWidth / img.naturalWidth)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) return image
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.72)
}
