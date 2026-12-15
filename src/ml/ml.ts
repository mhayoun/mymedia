// App side of the ML worker.

import type { Calibration, LabelStats, Misfiled, Prediction } from '../lib/classifier'
import type { Pair } from '../lib/similar'
import type { FoundFace } from './faceModel'
import type { PackedSet, Query, Request } from './protocol'

let worker: Worker | null = null
let nextId = 1
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()

function call<T>(req: Request, transfer: Transferable[] = []): Promise<T> {
  if (!worker) {
    worker = new Worker(new URL('./ml.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
      const p = pending.get(e.data.id)
      if (!p) return
      pending.delete(e.data.id)
      if (e.data.error) p.reject(new Error(e.data.error))
      else p.resolve(e.data.result)
    }
    const base = import.meta.env.BASE_URL
    const abs = (path: string) => new URL(`${base}${path}`, location.href).href
    void call({
      type: 'init',
      modelUrl: abs('models/dinov2-small/model_quantized.onnx'),
      wasmUrl: abs('ort/ort-wasm-simd-threaded.wasm'),
      faceDetUrl: abs('models/faces/yunet_2023mar.onnx'),
      faceRecUrl: abs('models/faces/sface_2021dec.onnx'),
    })
  }
  const id = nextId++
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject })
    worker!.postMessage({ id, req }, transfer)
  })
}

/**
 * Closes the worker and gives back its memory (the analysis models hold hundreds of MB, never given
 * back while it lives); the next call starts a new one. Calls still waiting fail.
 */
export function releaseMlWorker() {
  if (!worker) return
  worker.terminate()
  worker = null
  for (const p of pending.values()) p.reject(new Error('analysis stopped'))
  pending.clear()
}

/** Fingerprint of an image (or the average of several video frames). */
export function embed(images: Blob[]): Promise<Int8Array | null> {
  return call({ type: 'embed', images })
}

export function predictMany(set: PackedSet, queries: Query[], tau: number): Promise<Prediction[][]> {
  return call({ type: 'predict', set, queries, tau })
}

export function calibrate(set: PackedSet): Promise<Calibration> {
  return call({ type: 'calibrate', set })
}

export function evaluateSet(set: PackedSet, tau: number): Promise<LabelStats[]> {
  return call({ type: 'evaluate', set, tau })
}

/** Album photos that resemble another album of their category more than their own. */
export function misfiledIn(set: PackedSet, groups: Record<string, string>): Promise<Misfiled[]> {
  return call({ type: 'misfiled', set, groups })
}

/** Pairs of photos that look alike (resemblance `min` or more). */
export function similarIn(set: PackedSet, min: number): Promise<Pair[]> {
  return call({ type: 'similar', set, min })
}

/** Sharpness of each picture (null: unreadable). */
export function sharpnessIn(images: Blob[]): Promise<(number | null)[]> {
  return call({ type: 'sharpness', images })
}

/** Faces in each image (detection + fingerprint), computed on the device. */
export function findFacesIn(images: Blob[]): Promise<FoundFace[][]> {
  return call({ type: 'faces', images })
}
