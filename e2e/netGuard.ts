import type { Page, Request } from '@playwright/test'

/**
 * Premium 1.0 Gate 8a.1 — a network guard for the dev-only preview specs.
 *
 * The `/dev/app-shell` harness renders the real `AppShell`, and `AppShell`
 * statically mounts `AddFlow`, whose own hooks fire as soon as the harness
 * seeds a household id. Those requests go to the placeholder Supabase host
 * every e2e spec in this repository already uses — a host that does not
 * resolve — but "the browser issued a request that left the process" is still
 * not the same claim as "zero external contact".
 *
 * This guard makes the claim exact:
 *
 *  - the local preview origin is the only thing allowed onto the wire;
 *  - a placeholder-Supabase request is fulfilled LOCALLY (never dispatched),
 *    and recorded as `intercepted`;
 *  - anything else is aborted and recorded as a `violation`, so the calling
 *    test can fail on it.
 *
 * Route interception happens before the request reaches the network stack, so
 * no DNS lookup and no connection is made for anything but the local origin.
 * Nothing here changes production behaviour: it exists only inside Playwright.
 */

/** Hosts the preview is allowed to actually reach (the local preview server). */
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']

/** Hosts whose requests are answered locally instead of being dispatched. */
const INTERCEPTED_HOST_PATTERN = /(^|\.)placeholder\.supabase\.co$/

export interface NetworkGuard {
  /** URLs answered locally, never dispatched. */
  intercepted: string[]
  /** URLs to a host that is neither local nor an intercepted placeholder. */
  violations: string[]
  /** Responses that genuinely came back over the network from a non-local host. */
  successfulExternalRequests: string[]
}

function hostOf(request: Request): string {
  try {
    return new URL(request.url()).hostname
  } catch {
    return ''
  }
}

/**
 * Installs the guard on a page. Call before `page.goto`.
 *
 * PostgREST-shaped calls get an empty JSON array so the harness's queries
 * settle deterministically instead of throwing; every other intercepted call
 * gets an empty JSON object. Neither answer contains a credential, a token or
 * any real data.
 */
export async function installNetworkGuard(page: Page): Promise<NetworkGuard> {
  const guard: NetworkGuard = {
    intercepted: [],
    violations: [],
    successfulExternalRequests: [],
  }

  await page.route('**/*', async (route) => {
    const request = route.request()
    const host = hostOf(request)

    if (LOCAL_HOSTS.includes(host)) {
      await route.continue()
      return
    }

    if (INTERCEPTED_HOST_PATTERN.test(host)) {
      guard.intercepted.push(request.url())
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: request.url().includes('/rest/v1/rpc/') ? '{}' : '[]',
      })
      return
    }

    guard.violations.push(request.url())
    await route.abort()
  })

  // Belt and braces: if anything ever DID come back from a non-local host,
  // the guard above failed and the test must know.
  page.on('response', (response) => {
    const url = response.url()
    try {
      if (!LOCAL_HOSTS.includes(new URL(url).hostname) && !response.fromServiceWorker()) {
        if (!guard.intercepted.includes(url)) guard.successfulExternalRequests.push(url)
      }
    } catch {
      /* a non-URL response target cannot be external */
    }
  })

  return guard
}
