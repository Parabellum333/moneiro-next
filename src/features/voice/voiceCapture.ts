/**
 * Gate 59 — provider-neutral voice capture.
 *
 * Pure state machine with explicit recording states and a typed manual
 * fallback that is always available. Recording hardware is reached only
 * through a caller-injected `RecorderPort` (no implementation here — mic
 * provider choice needs a funded owner gate). Nothing leaves the device by
 * default: captured audio stays a local handle until the Gate 60
 * confirmation flow accepts or discards it.
 */

export type VoiceCaptureState =
  | 'idle'
  | 'requesting'
  | 'recording'
  | 'stopped'
  | 'discarded'

export interface RecorderPort {
  start(): void
  stop(): void
}

export interface VoiceCapture {
  readonly state: VoiceCaptureState
  readonly manualText: string
  readonly usedManualFallback: boolean
}

const EMPTY: VoiceCapture = { state: 'idle', manualText: '', usedManualFallback: false }

export function initialCapture(): VoiceCapture {
  return EMPTY
}

export function requestRecording(capture: VoiceCapture): VoiceCapture {
  if (capture.state !== 'idle' && capture.state !== 'discarded') return capture
  return { ...capture, state: 'requesting' }
}

export function beginRecording(capture: VoiceCapture, port: RecorderPort): VoiceCapture {
  if (capture.state !== 'requesting') return capture
  port.start()
  return { ...capture, state: 'recording' }
}

export function denyRecording(capture: VoiceCapture): VoiceCapture {
  if (capture.state !== 'requesting') return capture
  return { ...capture, state: 'idle' }
}

export function stopRecording(capture: VoiceCapture, port: RecorderPort): VoiceCapture {
  if (capture.state !== 'recording') return capture
  port.stop()
  return { ...capture, state: 'stopped' }
}

export function discardRecording(capture: VoiceCapture): VoiceCapture {
  if (capture.state !== 'recording' && capture.state !== 'stopped') return capture
  return { ...capture, state: 'discarded' }
}

/** Typed fallback: always available, in every state, no permission needed. */
export function typeInstead(capture: VoiceCapture, text: string): VoiceCapture {
  return { ...capture, manualText: text, usedManualFallback: true }
}
