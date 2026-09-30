import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  beginRecording,
  denyRecording,
  discardRecording,
  initialCapture,
  requestRecording,
  stopRecording,
  typeInstead,
  type RecorderPort,
} from './voiceCapture'

/** Gate 59 — explicit states, manual fallback, no default upload. */
function port(): RecorderPort & { starts: number; stops: number } {
  const p = { starts: 0, stops: 0, start() {}, stop() {} }
  p.start = () => {
    p.starts += 1
  }
  p.stop = () => {
    p.stops += 1
  }
  return p
}

describe('voice capture states', () => {
  it('walks idle → requesting → recording → stopped', () => {
    const p = port()
    const s0 = initialCapture()
    expect(s0.state).toBe('idle')
    const s1 = requestRecording(s0)
    expect(s1.state).toBe('requesting')
    const s2 = beginRecording(s1, p)
    expect(s2.state).toBe('recording')
    expect(p.starts).toBe(1)
    const s3 = stopRecording(s2, p)
    expect(s3.state).toBe('stopped')
    expect(p.stops).toBe(1)
  })

  it('refuses invalid transitions without touching the port', () => {
    const p = port()
    expect(beginRecording(initialCapture(), p).state).toBe('idle')
    expect(stopRecording(initialCapture(), p).state).toBe('idle')
    expect(discardRecording(initialCapture()).state).toBe('idle')
    expect(denyRecording(initialCapture()).state).toBe('idle')
    expect(p.starts).toBe(0)
    expect(p.stops).toBe(0)
  })

  it('denial returns to idle; discard works from recording or stopped', () => {
    const p = port()
    expect(denyRecording(requestRecording(initialCapture())).state).toBe('idle')
    const rec = beginRecording(requestRecording(initialCapture()), p)
    expect(discardRecording(rec).state).toBe('discarded')
    const stopped = stopRecording(beginRecording(requestRecording(initialCapture()), port()), port())
    expect(discardRecording(stopped).state).toBe('discarded')
    // A discarded capture can be requested again.
    expect(requestRecording(discardRecording(rec)).state).toBe('requesting')
  })

  it('typed fallback is always available and needs no permission', () => {
    expect(typeInstead(initialCapture(), 'coffee 12').manualText).toBe('coffee 12')
    const rec = beginRecording(requestRecording(initialCapture()), port())
    const typed = typeInstead(rec, 'tea 5')
    expect(typed.usedManualFallback).toBe(true)
    expect(typed.state).toBe('recording')
  })
})

describe('voice capture boundary', () => {
  it('contains no mic, network, provider, upload, or transcription primitive', () => {
    const source = readFileSync(join(process.cwd(), 'src/features/voice/voiceCapture.ts'), 'utf8')
    expect(source).not.toMatch(/\b(fetch|XMLHttpRequest|WebSocket|MediaRecorder|getUserMedia|AudioContext)\s*\(?/)
    expect(source).not.toMatch(/openai|whisper|deepgram|assemblyai|speech-to-text|transcri/i)
    expect(source).not.toMatch(/upload|sendBeacon|FormData/i)
    expect(source).not.toMatch(/import\.meta\.env|process\.env/)
  })
})
