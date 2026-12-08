import { useEffect } from 'react'
import { PUBLIC_OG_LOCALES, PUBLIC_SITE_ORIGIN, localizedPublicUrl, publicAlternates, publicLangFromSearch } from './publicSeo.js'

function setMeta(attribute, name, content) {
  let tag = document.querySelector(`meta[${attribute}="${name}"]`)
  if (!tag) {
    tag = document.createElement('meta')
    tag.setAttribute(attribute, name)
    document.head.appendChild(tag)
  }
  tag.setAttribute('content', content)
}

// Head tags of a public page that has its own copy in every language (/new-year, /catering): title,
// description, canonical and hreflang follow the language on screen, exactly as the prerendered
// HTML of that address states them. An address with ?lang= is that language's own page; the bare
// address stays the language-neutral one. Presentation only: nothing is fetched or remounted.
export function usePublicPageSeo({ url, lang, title, description, keywords }) {
  useEffect(() => {
    const previousTitle = document.title
    const canonical = document.querySelector('link[rel="canonical"]')
    const previousCanonical = canonical?.getAttribute('href')
    const pageUrl = localizedPublicUrl(url, publicLangFromSearch(window.location.search))

    document.title = title
    setMeta('name', 'description', description)
    if (keywords) setMeta('name', 'keywords', keywords)
    setMeta('property', 'og:title', title)
    setMeta('property', 'og:description', description)
    setMeta('property', 'og:url', pageUrl)
    setMeta('property', 'og:locale', PUBLIC_OG_LOCALES[lang] || PUBLIC_OG_LOCALES.ru)
    setMeta('name', 'twitter:title', title)
    setMeta('name', 'twitter:description', description)
    canonical?.setAttribute('href', pageUrl)
    document.documentElement.lang = lang

    document.querySelectorAll('link[rel="alternate"][hreflang]').forEach(link => link.remove())
    const alternates = publicAlternates(url).map(({ hreflang, href }) => {
      const link = document.createElement('link')
      link.setAttribute('rel', 'alternate')
      link.setAttribute('hreflang', hreflang)
      link.setAttribute('href', href)
      document.head.appendChild(link)
      return link
    })

    return () => {
      document.title = previousTitle
      canonical?.setAttribute('href', previousCanonical || `${PUBLIC_SITE_ORIGIN}/`)
      alternates.forEach(link => link.remove())
    }
  }, [url, lang, title, description, keywords])
}
