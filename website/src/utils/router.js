/**
 * History API-based router for single-page navigation
 * Deployed under a base path (e.g., /Semantic-Anchors/)
 */

import { i18n } from '../i18n.js'

const routes = new Map()
let currentRoute = null
let routeBeforeModal = null
let scrollBeforeModal = 0

// The card highlighted by a /contract/:id route — cleared on the next route
// change so the marker tracks the URL instead of fading on a timer (#611).
const CONTRACT_HIGHLIGHT_CLASSES = ['ring-2', 'ring-blue-400']
let highlightedContractCard = null

// Routing is decided here, but route-dependent chrome (e.g. the header
// anchor counter, visible only on the home grid) lives elsewhere — announce
// every resolved route as a DOM event instead of importing UI modules (#615).
function announceRoute(path) {
  document.dispatchEvent(new CustomEvent('route:changed', { detail: { path } }))
}

function clearContractHighlight() {
  if (highlightedContractCard) {
    highlightedContractCard.classList.remove(...CONTRACT_HIGHLIGHT_CLASSES)
    highlightedContractCard = null
  }
}

// Base path for GitHub Pages subdirectory deployment
const BASE_PATH = import.meta.env.BASE_URL.replace(/\/$/, '')

// Page titles for SEO and browser tabs
const ROUTE_TITLES = {
  '/': 'Semantic Anchors — Shared Vocabulary for LLM Communication',
  '/about': 'About — Semantic Anchors',
  '/contracts': 'Semantic Contracts — Semantic Anchors',
  '/spec-driven-development': 'Spec-Driven Development with Semantic Anchors',
  '/brownfield': 'Brownfield Workflow — Semantic Anchors',
  '/brownfield-experiment-report': 'Brownfield Experiment 1a Report — Semantic Anchors',
  '/brownfield-fair-comparison': 'Brownfield Fair Comparison — Semantic Anchors',
  '/socratic-recovery-skill': 'Socratic Code-Theory Recovery Skill — Semantic Anchors',
  '/arc42-documentation-skill': 'arc42 Documentation Authoring Skill — Semantic Anchors',
  '/cinematic-deck-skill': 'Cinematic Deck Skill — Semantic Anchors',
  '/anchor-prior-test': 'Anchor Prior Test Skill — Semantic Anchors',
  '/prior-tests': 'Prior-Test Register — Semantic Anchors',
  '/harness-inventory': 'The Harness Inventory — Semantic Anchors',
  '/training-data-vs-practice':
    'An Anchor Delivers Only as Far as the Prior Reaches — Semantic Anchors',
  '/style-gallery': 'Design Styles Compared — Semantic Anchors',
  '/prompting-ux-design':
    'A Design Prompt Works When It Names One Anchor per Layer — Semantic Anchors',
  '/evaluations': 'Evaluations — Semantic Anchors',
  '/contributing': 'Contributing — Semantic Anchors',
  '/changelog': 'Changelog — Semantic Anchors',
  '/agentskill': 'AgentSkill — Semantic Anchors',
  '/rejected-proposals': 'Rejected Proposals — Semantic Anchors',
  '/all-anchors': 'Full Reference — Semantic Anchors',
}

/**
 * Strip base path from a pathname to get the route
 */
function stripBase(pathname) {
  if (BASE_PATH && pathname.startsWith(BASE_PATH)) {
    return pathname.slice(BASE_PATH.length) || '/'
  }
  return pathname || '/'
}

/**
 * Build a full pathname from a route path
 */
function buildPath(route) {
  return BASE_PATH + route
}

/**
 * Split an optional language prefix off a route path. The pre-rendered
 * German pages live under /de/<route> (e.g. /de/about); the SPA resolves
 * them to the same route handlers with the language switched to German.
 * @param {string} path - Route path with the base already stripped.
 * @returns {{path: string, lang: string|null}}
 */
function splitLangPrefix(path) {
  if (path === '/de') return { path: '/', lang: 'de' }
  if (path.startsWith('/de/')) return { path: path.slice(3), lang: 'de' }
  return { path, lang: null }
}

/**
 * Register a route handler
 * @param {string} path - Route path (e.g., '/', '/about', '/contributing')
 * @param {Function} handler - Function to call when route is active
 */
export function addRoute(path, handler) {
  routes.set(path, handler)
}

/**
 * Navigate to a specific route
 * @param {string} path - Route path
 * @param {object} [options]
 * @param {boolean} [options.replace=false] - Replace current history entry instead of pushing
 */
export function navigate(path, { replace = false } = {}) {
  const method = replace ? 'replaceState' : 'pushState'
  history[method](null, '', buildPath(path))
  handleRoute()
}

/**
 * Get current route path
 * @returns {string} Current route path
 */
export function getCurrentRoute() {
  // Support legacy hash URLs for backward compatibility
  const path = window.location.hash.startsWith('#/')
    ? window.location.hash.slice(1)
    : splitLangPrefix(stripBase(window.location.pathname)).path
  // Normalize trailing slash: the pre-rendered pages are served as directory
  // indexes (/about/), but route keys and route comparisons use /about.
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path
}

/**
 * Initialize router and handle navigation
 */
export function initRouter() {
  // Redirect legacy hash URLs to clean URLs
  if (window.location.hash.startsWith('#/')) {
    const route = window.location.hash.slice(1)
    history.replaceState(null, '', buildPath(route))
  }

  // Handle initial route
  handleRoute()

  // Listen for browser back/forward
  window.addEventListener('popstate', handleRoute)

  // Intercept link clicks for SPA navigation
  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href]')
    if (!link) return

    const href = link.getAttribute('href')

    // Skip external links, new tab links, modifier keys, and non-http links
    if (
      !href ||
      href.startsWith('http') ||
      href.startsWith('mailto:') ||
      link.target === '_blank' ||
      link.hasAttribute('download') ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey
    )
      return

    // Skip anchor-only links (e.g., #section-heading within a page)
    if (href.startsWith('#') && !href.startsWith('#/')) return

    // Handle legacy hash links (e.g., #/anchor/xxx from rendered AsciiDoc)
    if (href.startsWith('#/')) {
      e.preventDefault()
      history.pushState(null, '', buildPath(href.slice(1)))
      handleRoute()
      return
    }

    // Handle internal route links (e.g., /about, /anchor/xxx)
    if (href.startsWith('/') || href.startsWith(BASE_PATH)) {
      e.preventDefault()
      // Ensure BASE_PATH is prepended for bare routes like /about
      const fullPath = href.startsWith(BASE_PATH) ? href : buildPath(href)
      history.pushState(null, '', fullPath)
      handleRoute()
    }
  })
}

/**
 * Handle route change
 */
// SPA pageview tracking for GoatCounter. count.js auto-counts the initial full
// page load, so the first handleRoute() is skipped to avoid a double hit; every
// later client-side route change — including each opened anchor (/anchor/:id) —
// is reported with its resolved path and title, giving per-anchor view counts.
// Privacy is unchanged: path only, no query string, no personal data.
let firstRouteHandled = false
function trackPageview() {
  if (!firstRouteHandled) {
    firstRouteHandled = true
    return
  }
  const gc = typeof window !== 'undefined' ? window.goatcounter : null
  if (gc && typeof gc.count === 'function') {
    gc.count({
      path: window.location.pathname,
      title: document.title,
      // Report the referrer only on the initial load (handled by count.js).
      // document.referrer is fixed for the whole SPA session, so without this
      // every in-app view would be re-credited to the entry referrer (e.g.
      // heise), inflating that referrer's page list. A callback returning ''
      // drops the referrer for client-side navigations.
      referrer: function () {
        return ''
      },
    })
  }
}

// Close the anchor modal if it is open. Called when a non-anchor route is
// resolved so the modal doesn't linger over the page after Back/forward or
// in-app navigation. On a non-anchor route closeModal() does not touch the URL.
function closeOpenAnchorModal() {
  const modal = typeof document !== 'undefined' ? document.getElementById('anchor-modal') : null
  if (modal && !modal.classList.contains('hidden')) {
    import('../components/anchor-modal.js').then(({ closeModal }) => closeModal())
  }
}

function handleRoute() {
  // A /de/<route> URL (pre-rendered German page) switches the app language
  // before the route handler runs, so the SPA hydrates in German.
  const { lang } = splitLangPrefix(stripBase(window.location.pathname))
  if (lang) i18n.setLang(lang)

  const path = getCurrentRoute()

  // Check for anchor route (/anchor/:id)
  if (path.startsWith('/anchor/')) {
    const anchorId = path.replace('/anchor/', '')
    const safeAnchorId = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(anchorId) ? anchorId : null
    if (!safeAnchorId) return

    // Remember the current route and scroll position for restoring after modal close
    routeBeforeModal = currentRoute
    scrollBeforeModal = window.scrollY

    // Only navigate to home if no page is currently rendered
    if (!currentRoute) {
      const homeHandler = routes.get('/')
      if (typeof homeHandler === 'function') {
        currentRoute = '/'
        homeHandler()
      }
    }
    // Restore scroll position
    window.scrollTo(0, scrollBeforeModal)

    // Set title to anchor name
    const readableName = safeAnchorId.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
    document.title = `${readableName} — Semantic Anchors`
    trackPageview()

    // Open the anchor modal as overlay on current page
    import('../components/anchor-modal.js').then(({ showAnchorDetails }) => {
      showAnchorDetails(safeAnchorId)
    })
    return
  }

  // Check for contract route (/contract/:id) — pre-rendered as real pages,
  // resolved by the SPA to the contracts page scrolled to that contract's
  // card (#611). Unlike anchors there is no modal; the card is highlighted
  // in place.
  if (path.startsWith('/contract/')) {
    const contractId = path.replace('/contract/', '')
    const safeContractId = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(contractId) ? contractId : null
    if (!safeContractId) return

    clearContractHighlight()
    closeOpenAnchorModal()
    const contractsHandler = routes.get('/contracts')
    if (typeof contractsHandler === 'function') {
      currentRoute = '/contracts'
      contractsHandler()
    }
    trackPageview()

    // The contracts page renders asynchronously — on a direct page load it
    // still has to fetch contracts.json first, so the card appears later
    // than the next tick. Poll briefly (up to ~3s) instead of checking
    // once; title the page after the card heading (real title, not a
    // de-kebab-cased slug), bring the card into view, and highlight it
    // persistently until the next route change.
    const locateContractCard = (attempt = 0) => {
      const card = document.querySelector(`[data-contract-id="${safeContractId}"]`)
      if (!card) {
        if (attempt < 30) setTimeout(() => locateContractCard(attempt + 1), 100)
        return
      }
      const heading = card.querySelector('h3')
      const readableName =
        (heading && heading.textContent.trim()) ||
        safeContractId.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
      document.title = `${readableName} — Semantic Anchors`
      card.scrollIntoView({ behavior: 'smooth', block: 'start' })
      card.classList.add(...CONTRACT_HIGHLIGHT_CLASSES)
      highlightedContractCard = card
    }
    locateContractCard()
    announceRoute(path)
    return
  }

  clearContractHighlight()

  // Leaving an anchor route: close any open anchor modal so Back/forward and
  // in-app navigation don't leave it stranded as an overlay over the page.
  closeOpenAnchorModal()

  const handler = routes.get(path)

  if (typeof handler === 'function') {
    currentRoute = path
    document.title = ROUTE_TITLES[path] || 'Semantic Anchors'
    handler()
    trackPageview()
    announceRoute(path)
  } else {
    // Default to home if route not found
    const homeHandler = routes.get('/')
    if (typeof homeHandler === 'function') {
      currentRoute = '/'
      document.title = ROUTE_TITLES['/']
      homeHandler()
      announceRoute('/')
    }
  }
}

/**
 * Check if a route is currently active
 * @param {string} path - Route path to check
 * @returns {boolean} True if route is active
 */
export function isActive(path) {
  return currentRoute === path
}

/**
 * Get the route that was active before the anchor modal opened
 * @returns {string|null} Previous route path
 */
export function getRouteBeforeModal() {
  return routeBeforeModal
}

/**
 * Get the scroll position that was active before the anchor modal opened
 * @returns {number} Scroll Y position
 */
export function getScrollBeforeModal() {
  return scrollBeforeModal
}

export { buildPath }
