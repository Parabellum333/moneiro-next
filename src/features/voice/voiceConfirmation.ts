/**
 * Gate 60 — voice confirmation and safety.
 *
 * Pure review-before-apply: a captured draft never applies silently. The
 * draft moves pending → confirmed | cancelled | corrected | ambiguous, and
 * `applyDraft` refuses anything but an explicitly confirmed draft. Empty
 * text or a caller-flagged low-confidence capture becomes ambiguous with
 * a reason instead of guessing. Correction replaces the text and moves the
 * draft to `corrected`, which is still under review: it can be corrected
 * again, confirmed, or cancelled. This module writes nothing — the caller applies
 * only confirmed drafts through its own explicit path.
 */

export type VoiceDraftState = 'pending' | 'confirmed' | 'cancelled' | 'corrected' | 'ambiguous'

export interface VoiceDraft {
  readonly state: VoiceDraftState
  readonly text: string
  readonly source: 'voice' | 'typed'
  readonly reason: string | null
}

export function draftCapture(text: string, source: 'voice' | 'typed'): VoiceDraft {
  const trimmed = text.trim()
  if (trimmed === '') {
    return { state: 'ambiguous', text: '', source, reason: 'nothing was captured' }
  }
  return { state: 'pending', text: trimmed, source, reason: null }
}

export function markLowConfidence(draft: VoiceDraft): VoiceDraft {
  if (draft.state !== 'pending') return draft
  return { ...draft, state: 'ambiguous', reason: 'low confidence capture' }
}

export function confirmDraft(draft: VoiceDraft): VoiceDraft {
  if (draft.state !== 'pending' && draft.state !== 'corrected') return draft
  return { ...draft, state: 'confirmed', reason: null }
}

export function cancelDraft(draft: VoiceDraft): VoiceDraft {
  if (draft.state === 'confirmed') return draft
  return { ...draft, state: 'cancelled', reason: null }
}

export function correctDraft(draft: VoiceDraft, text: string): VoiceDraft {
  if (draft.state !== 'pending' && draft.state !== 'ambiguous' && draft.state !== 'corrected') return draft
  const trimmed = text.trim()
  if (trimmed === '') return draft
  return { ...draft, state: 'corrected', text: trimmed, reason: null }
}

/** Applies only an explicitly confirmed draft; everything else is refused. */
export function applyDraft(draft: VoiceDraft): { applied: true; text: string } | { applied: false; reason: string } {
  if (draft.state !== 'confirmed') {
    return { applied: false, reason: `draft is ${draft.state}, not confirmed` }
  }
  return { applied: true, text: draft.text }
}
