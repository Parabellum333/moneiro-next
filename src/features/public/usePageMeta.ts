import { useEffect } from 'react'

/**
 * Etapa 8B — sets `document.title` and the `<meta name="description">` tag
 * for the current public page. No new dependency (react-helmet/etc. is not
 * installed and this etapa may not add one) — a plain `useEffect` is
 * sufficient for a client-rendered SPA with no server-side rendering to
 * coordinate with. Each public page owns its own distinct title/description
 * (docs/public-site-and-legal.md § 4's own per-page SEO requirement); no
 * canonical URL is set yet (§ 6 — domain/hosting is still an open decision)
 * and no JSON-LD is added (§ 6 — pending the legal-entity decision).
 */
export function usePageMeta(title: string, description: string): void {
  useEffect(() => {
    const previousTitle = document.title
    document.title = title

    let meta = document.querySelector<HTMLMetaElement>('meta[name="description"]')
    const previousDescription = meta?.getAttribute('content') ?? null
    const createdMeta = !meta
    if (!meta) {
      meta = document.createElement('meta')
      meta.setAttribute('name', 'description')
      document.head.appendChild(meta)
    }
    meta.setAttribute('content', description)

    return () => {
      document.title = previousTitle
      if (createdMeta) {
        meta?.remove()
      } else if (previousDescription !== null) {
        meta?.setAttribute('content', previousDescription)
      }
    }
  }, [title, description])
}
