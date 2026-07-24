import { useCallback, useMemo, useRef, useState } from 'react'
import { EdgeFxRateProvider, convertWithProvider } from './fxService'
import type { ConvertInput, FxRateProvider } from './fxService'
import type { FxConversion } from './types'

/**
 * Drives an FX conversion: it looks up the reference rate (via the edge function
 * provider) and exposes an explicit state — ready / missing / offline / invalid.
 * A network or provider failure never yields an invented rate. The provider is
 * injectable so flows and tests can supply a deterministic one.
 */

export type FxConversionState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; conversion: FxConversion }
  | { status: 'missing' }
  | { status: 'offline' }
  | { status: 'invalid'; code: string }

export function useFxConversion(deps?: { provider?: FxRateProvider }) {
  const provider = useMemo(() => deps?.provider ?? new EdgeFxRateProvider(), [deps?.provider])
  const [state, setState] = useState<FxConversionState>({ status: 'idle' })
  const reqId = useRef(0)

  const convert = useCallback(
    async (input: ConvertInput) => {
      reqId.current += 1
      const myReq = reqId.current
      setState({ status: 'loading' })
      const outcome = await convertWithProvider(provider, input)
      if (reqId.current !== myReq) return
      if (outcome.status === 'ok') setState({ status: 'ready', conversion: outcome.conversion })
      else if (outcome.status === 'missing') setState({ status: 'missing' })
      else if (outcome.status === 'offline') setState({ status: 'offline' })
      else setState({ status: 'invalid', code: outcome.code })
    },
    [provider],
  )

  const reset = useCallback(() => {
    reqId.current += 1
    setState({ status: 'idle' })
  }, [])

  return { state, convert, reset }
}
