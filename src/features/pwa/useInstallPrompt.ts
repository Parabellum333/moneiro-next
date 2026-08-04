import { useEffect, useState } from 'react'
import { getInstallSnapshot, subscribeInstallState, type InstallState } from './installController'

/** React binding for installController's module-singleton state. */
export function useInstallPrompt(): InstallState {
  const [state, setState] = useState<InstallState>(getInstallSnapshot)
  useEffect(() => subscribeInstallState(setState), [])
  return state
}
