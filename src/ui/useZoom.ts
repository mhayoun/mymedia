// Zoom of the photo in the viewer: two fingers or a double tap on a phone; the wheel, a double click,
// the buttons or the + - 0 keys on a computer. Zoomed in, the photo is moved with a finger or the mouse.

import { useCallback, useEffect, useRef, useState } from 'react'
import { keepInside, NO_ZOOM, zoomAt, type Zoom } from '../lib/zoom'

const STEP = 1.5
const DOUBLE_TAP_SCALE = 2.5
const DOUBLE_TAP_MS = 300

type Point = { x: number; y: number }

/** `id`: the photo shown (another one starts whole). `enabled`: photos only. `sideways`: shown turned by a quarter. */
export function useZoom(id: string, enabled: boolean, sideways: boolean) {
  const stage = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<{ id: string; zoom: Zoom }>({ id, zoom: NO_ZOOM })
  const [gesture, setGesture] = useState(false)
  const zoom = enabled && state.id === id ? state.zoom : NO_ZOOM
  const pointers = useRef(new Map<number, Point>())
  const lastTap = useRef<{ time: number; at: Point } | null>(null)
  const downAt = useRef<Point | null>(null)

  const change = useCallback(
    (next: (z: Zoom) => Zoom) => {
      const el = stage.current
      if (!el || !enabled) return
      const img = el.querySelector<HTMLImageElement>('.turn img:not(.placeholder):not(.loading-original)')
      const screen = { w: el.clientWidth, h: el.clientHeight }
      const w = img?.offsetWidth || screen.w
      const h = img?.offsetHeight || screen.h
      const photo = sideways ? { w: h, h: w } : { w, h }
      setState((s) => ({ id, zoom: keepInside(next(s.id === id ? s.zoom : NO_ZOOM), photo, screen) }))
    },
    [enabled, id, sideways],
  )

  const zoomIn = useCallback(() => change((z) => zoomAt(z, z.scale * STEP, { x: 0, y: 0 })), [change])
  const zoomOut = useCallback(() => change((z) => zoomAt(z, z.scale / STEP, { x: 0, y: 0 })), [change])
  const reset = useCallback(() => change(() => NO_ZOOM), [change])

  /** From the centre of the stage. */
  const pointOf = (e: { clientX: number; clientY: number }): Point => {
    const r = stage.current!.getBoundingClientRect()
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 }
  }
  const toggle = (at: Point) => change((z) => (z.scale > 1 ? NO_ZOOM : zoomAt(z, DOUBLE_TAP_SCALE, at)))
  const onControl = (e: React.SyntheticEvent) => !!(e.target as HTMLElement).closest('button, a')

  // Not through React: its wheel listener is passive and could not keep the page (or Ctrl + wheel) still.
  useEffect(() => {
    const el = stage.current
    if (!el || !enabled) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const pixels = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY
      // Two fingers on a touchpad arrive as Ctrl + wheel, by small steps.
      const factor = Math.exp(-Math.max(-150, Math.min(150, pixels)) * (e.ctrlKey ? 0.01 : 0.002))
      const at = pointOf(e)
      change((z) => zoomAt(z, z.scale * factor, at))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [change, enabled])

  const onPointerDown = (e: React.PointerEvent) => {
    if (!enabled || onControl(e) || (e.pointerType === 'mouse' && e.button !== 0)) return
    const at = pointOf(e)
    pointers.current.set(e.pointerId, at)
    downAt.current = pointers.current.size === 1 ? at : null
    if (pointers.current.size > 1) lastTap.current = null
    stage.current?.setPointerCapture(e.pointerId)
    setGesture(true)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const before = pointers.current.get(e.pointerId)
    if (!before) return
    const at = pointOf(e)
    const other = [...pointers.current].find(([k]) => k !== e.pointerId)?.[1]
    pointers.current.set(e.pointerId, at)
    if (other) {
      const middle = (a: Point) => ({ x: (a.x + other.x) / 2, y: (a.y + other.y) / 2 })
      const apart = (a: Point) => Math.max(1, Math.hypot(a.x - other.x, a.y - other.y))
      const factor = apart(at) / apart(before)
      change((z) => zoomAt(z, z.scale * factor, middle(before), middle(at)))
    } else change((z) => (z.scale > 1 ? { ...z, x: z.x + at.x - before.x, y: z.y + at.y - before.y } : z))
  }
  const onPointerEnd = (e: React.PointerEvent) => {
    if (!pointers.current.delete(e.pointerId)) return
    if (!pointers.current.size) setGesture(false)
    if (e.type !== 'pointerup' || e.pointerType === 'mouse') return
    // Double tap, by hand: iPhone gives no reliable double click.
    const at = pointOf(e)
    const near = (p: Point | null | undefined, px: number) => !!p && Math.hypot(at.x - p.x, at.y - p.y) < px
    if (!near(downAt.current, 10)) {
      lastTap.current = null
      return
    }
    const now = performance.now()
    if (lastTap.current && now - lastTap.current.time < DOUBLE_TAP_MS && near(lastTap.current.at, 40)) {
      lastTap.current = null
      toggle(at)
    } else lastTap.current = { time: now, at }
  }
  const lastPointer = useRef('')
  const onDoubleClick = (e: React.MouseEvent) => {
    if (enabled && lastPointer.current === 'mouse' && !onControl(e)) toggle(pointOf(e))
  }

  return {
    stage,
    zoom,
    gesture,
    zoomIn,
    zoomOut,
    reset,
    handlers: {
      onPointerDown: (e: React.PointerEvent) => {
        lastPointer.current = e.pointerType
        onPointerDown(e)
      },
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd,
      onDoubleClick,
      // The browser would drag the image itself.
      onDragStart: (e: React.DragEvent) => {
        if (enabled) e.preventDefault()
      },
    },
  }
}
