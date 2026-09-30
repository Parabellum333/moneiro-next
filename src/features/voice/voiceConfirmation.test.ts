import { describe, expect, it } from 'vitest'
import {
  applyDraft,
  cancelDraft,
  confirmDraft,
  correctDraft,
  draftCapture,
  markLowConfidence,
} from './voiceConfirmation'

/** Gate 60 — review-before-apply, cancel, ambiguity, correction. */
describe('voice confirmation', () => {
  it('captures a pending draft and confirms it explicitly', () => {
    const d = draftCapture('  coffee 12  ', 'voice')
    expect(d).toEqual({ state: 'pending', text: 'coffee 12', source: 'voice', reason: null })
    const c = confirmDraft(d)
    expect(c.state).toBe('confirmed')
    expect(applyDraft(c)).toEqual({ applied: true, text: 'coffee 12' })
  })

  it('refuses to apply anything but a confirmed draft', () => {
    const pending = draftCapture('tea 5', 'typed')
    expect(applyDraft(pending)).toEqual({ applied: false, reason: 'draft is pending, not confirmed' })
    const cancelled = cancelDraft(pending)
    expect(applyDraft(cancelled).applied).toBe(false)
    // Confirmed drafts cannot be cancelled away silently either.
    expect(cancelDraft(confirmDraft(pending)).state).toBe('confirmed')
  })

  it('treats empty captures as ambiguous, never as content', () => {
    const d = draftCapture('   ', 'voice')
    expect(d.state).toBe('ambiguous')
    expect(d.reason).toBe('nothing was captured')
    expect(applyDraft(d).applied).toBe(false)
  })

  it('flags low-confidence captures as ambiguous', () => {
    const d = markLowConfidence(draftCapture('mumble', 'voice'))
    expect(d.state).toBe('ambiguous')
    expect(d.reason).toBe('low confidence capture')
    // Only pending drafts can be flagged; confirmed ones are untouched.
    const c = confirmDraft(draftCapture('clear', 'voice'))
    expect(markLowConfidence(c)).toBe(c)
  })

  it('correction replaces the text and returns to review', () => {
    const d = markLowConfidence(draftCapture('mubble', 'voice'))
    const corrected = correctDraft(d, 'muffin 8')
    expect(corrected).toEqual({ state: 'corrected', text: 'muffin 8', source: 'voice', reason: null })
    expect(applyDraft(corrected).applied).toBe(false)
    expect(applyDraft(confirmDraft(corrected))).toEqual({ applied: true, text: 'muffin 8' })
    // Empty corrections and corrections of settled drafts are ignored.
    expect(correctDraft(d, '  ')).toBe(d)
    expect(correctDraft(confirmDraft(draftCapture('x', 'typed')), 'y').state).toBe('confirmed')
    // A corrected draft is still under review, so it can be corrected again.
    expect(correctDraft(corrected, 'muffin 9')).toEqual({ ...corrected, text: 'muffin 9' })
  })
})
