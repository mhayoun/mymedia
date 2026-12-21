// The zoom of the photo in the viewer: its scale and its shift, in pixels from the centre of the screen.

export interface Zoom {
  scale: number
  x: number
  y: number
}

export interface Size {
  w: number
  h: number
}

export const NO_ZOOM: Zoom = { scale: 1, x: 0, y: 0 }
export const MAX_ZOOM = 8

const between = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

/** The photo cannot leave the screen: shifted at most up to its edges, centred where it is smaller than the screen. */
export function keepInside(z: Zoom, photo: Size, stage: Size): Zoom {
  const maxX = Math.max(0, (photo.w * z.scale - stage.w) / 2)
  const maxY = Math.max(0, (photo.h * z.scale - stage.h) / 2)
  // "+ 0": never -0.
  return { scale: z.scale, x: between(z.x, -maxX, maxX) + 0, y: between(z.y, -maxY, maxY) + 0 }
}

/** Zooms to `scale`: what is under `from` (a point from the centre of the screen) comes under `to`. */
export function zoomAt(z: Zoom, scale: number, from: { x: number; y: number }, to = from): Zoom {
  const s = between(scale, 1, MAX_ZOOM)
  if (s === 1) return NO_ZOOM
  const k = s / z.scale
  return { scale: s, x: to.x - (from.x - z.x) * k, y: to.y - (from.y - z.y) * k }
}
