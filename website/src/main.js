import './styles/main.css'
import { i18n, applyTranslations } from './i18n.js'
import { initTheme, toggleTheme, currentTheme } from './theme.js'
import { renderHeader } from './components/header.js'
import { renderMain } from './components/main-content.js'
import { renderFooter } from './components/footer.js'
import {
  renderCardGrid,
  initCardGrid,
  applyCardFilters,
  updateAnchorCount,
  setFeedbackData,
  updateCategoryIntros,
} from './components/card-grid.js'
import { fetchData, fetchContractsData, fetchAnchorsData } from './utils/data-loader.js'
import { buildSearchIndex, isIndexReady, isIndexBuilding } from './utils/search-index.js'
import {
  initRouter,
  addRoute,
  navigate,
  getCurrentRoute as getCurrentRouteSync,
} from './utils/router.js'
import { renderDocPage, loadDocContent } from './components/doc-page.js'
import {
  createOnboardingModal,
  showOnboarding,
  shouldShowOnboarding,
} from './components/onboarding-modal.js'
import { renderContractsPage, initContractsPage } from './components/contracts-page.js'

const APP_VERSION = '0.8.6'

window.copyAnchorLink = async function copyAnchorLink(anchorId) {
  const url = `${window.location.origin}${import.meta.env.BASE_URL}anchor/${anchorId}`

  try {
    await navigator.clipboard.writeText(url)
    window.showToast(i18n.t('card.linkCopied'))
  } catch (err) {
    console.error('Failed to copy link:', err)
  }
}

window.copyAnchorKeyword = async function copyAnchorKeyword(keyword) {
  try {
    await navigator.clipboard.writeText(keyword)
    window.showToast(i18n.t('card.keywordCopied'))
  } catch (err) {
    console.error('Failed to copy keyword:', err)
  }
}

window.showToast = function showToast(message) {
  const toast = document.createElement('div')
  toast.className =
    'fixed bottom-4 right-4 bg-green-600 text-white px-4 py-2 rounded-lg shadow-lg z-50 animate-fade-in'
  toast.textContent = message

  document.body.appendChild(toast)

  setTimeout(() => {
    toast.classList.add('animate-fade-out')
    setTimeout(() => toast.remove(), 300)
  }, 2000)
}

let appData = null
let dataLoadingPromise = null
let searchIndexTriggered = false
let anchorModalModulePromise = null

function getAnchorModalModule() {
  if (!anchorModalModulePromise) {
    anchorModalModulePromise = import('./components/anchor-modal.js')
  }
  return anchorModalModulePromise
}

function ensureDataLoaded() {
  if (appData) return Promise.resolve(appData)

  if (!dataLoadingPromise) {
    dataLoadingPromise = fetchData()
      .then((data) => {
        appData = data
        setFeedbackData(data.feedback)
        return data
      })
      .catch((error) => {
        dataLoadingPromise = null
        throw error
      })
  }

  return dataLoadingPromise
}

function triggerSearchIndexBuild() {
  if (!appData || searchIndexTriggered || isIndexReady() || isIndexBuilding()) return

  searchIndexTriggered = true
  buildSearchIndex(appData.anchors)
    .then(() => {
      ;['search-input', 'header-search-input'].forEach((id) => {
        const el = document.getElementById(id)
        if (el) el.placeholder = `${i18n.t('search.placeholder')} ${i18n.t('search.fullText')}`
      })
    })
    .catch((err) => {
      console.warn('Search index build failed:', err)
      searchIndexTriggered = false
    })
}

/**
 * Hydrate the #app element on boot.
 *
 * The production build ships website/index.html with a static skeleton
 * inside #app: a #shell-header placeholder, a real #page-content div, and
 * a #shell-footer placeholder. Reserving those boxes at first paint
 * eliminates the empty-→-populated layout shift that used to dominate CLS
 * on the homepage (see #432).
 *
 * If the skeleton is present, replace just the header + footer placeholders
 * in place — #page-content remains untouched so the route handlers can
 * populate it normally.
 *
 * If the skeleton is absent (dev server / non-prerendered load) we still
 * need the shell, so fall back to the previous full rewrite of #app.
 */
function hydrateShell(app) {
  const shellHeader = document.getElementById('shell-header')
  const shellFooter = document.getElementById('shell-footer')
  if (shellHeader && shellFooter) {
    shellHeader.outerHTML = renderHeader()
    shellFooter.outerHTML = renderFooter(APP_VERSION)
    return
  }
  const shellHtml = `
    ${renderHeader()}
    <div id="page-content"></div>
    ${renderFooter(APP_VERSION)}
  `
  app.innerHTML = shellHtml
}

function initApp() {
  i18n.init()
  initTheme()
  getAnchorModalModule().then(({ createModal }) => createModal())

  addRoute('/', renderHomePage)
  addRoute('/about', renderAboutPage)
  addRoute('/contributing', renderContributingPage)
  addRoute('/changelog', renderChangelogPage)
  addRoute('/agentskill', renderAgentSkillPage)
  addRoute('/rejected-proposals', renderRejectedProposalsPage)
  addRoute('/all-anchors', renderAllAnchorsPage)
  addRoute('/spec-driven-development', renderWorkflowPage)
  addRoute('/workflow', () => navigate('/spec-driven-development', { replace: true }))
  addRoute('/brownfield', renderBrownfieldPage)
  addRoute('/brownfield-experiment-report', renderBrownfieldExperimentReportPage)
  addRoute('/brownfield-fair-comparison', renderBrownfieldFairComparisonPage)
  addRoute('/socratic-recovery-skill', renderSocraticRecoverySkillPage)
  addRoute('/arc42-documentation-skill', renderArc42DocumentationSkillPage)
  addRoute('/cinematic-deck-skill', renderCinematicDeckSkillPage)
  addRoute('/anchor-prior-test', renderAnchorPriorTestPage)
  addRoute('/prior-tests', renderPriorTestsPage)
  addRoute('/harness-inventory', renderHarnessInventoryPage)
  addRoute('/training-data-vs-practice', renderTrainingDataPage)
  addRoute('/style-gallery', renderStyleGalleryPage)
  addRoute('/prompting-ux-design', renderPromptingUxPage)
  addRoute('/contracts', renderContractsPageHandler)
  addRoute('/evaluations', renderEvaluationsPage)

  const app = document.querySelector('#app')
  if (!app) return

  hydrateShell(app)

  applyTranslations()
  updateThemeIcon()
  bindThemeToggle()
  bindLanguageToggle()
  bindMobileMenu()
  bindMoreMenu()
  bindOnboardingButton()
  updateActiveNavLink()

  createOnboardingModal()

  // Search, role filter and counter only mean something next to the home
  // grid — hide the whole control row on every other route (#615).
  const syncCatalogControlsVisibility = (path) => {
    document.getElementById('header-catalog-controls')?.classList.toggle('hidden', path !== '/')
  }
  document.addEventListener('route:changed', (e) => syncCatalogControlsVisibility(e.detail.path))

  initRouter()
  syncCatalogControlsVisibility(getCurrentRouteSync())

  if (shouldShowOnboarding()) {
    showOnboarding()
  }

  ensureDataLoaded()
    .then(() => {
      populateHeaderRoleFilter()
      bindHeaderSearchInput()
    })
    .catch((err) => {
      console.error('Failed to load app data:', err)
    })
}

function renderHomePage() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderMain()
  updateActiveNavLink()
  bindAnchorSelection()

  ensureDataLoaded()
    .then(() => {
      initCardGridVisualization()
    })
    .catch((err) => {
      console.error('Failed to initialize home page:', err)
      const container = document.getElementById('main-content')
      if (container) {
        container.innerHTML =
          '<div class="text-red-500 p-8">Failed to load anchors. Please try again later.</div>'
      }
    })
}

function renderAboutPage() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderDocPage()
  updateActiveNavLink()
  loadDocContent('docs/about.adoc')
}

function renderContributingPage() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderDocPage()
  updateActiveNavLink()
  loadDocContent('CONTRIBUTING.adoc')
}

function renderChangelogPage() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderDocPage()
  updateActiveNavLink()
  loadDocContent('docs/changelog.adoc')
}

function renderAgentSkillPage() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderDocPage()
  updateActiveNavLink()
  loadDocContent('docs/agentskill.adoc')
}

function renderRejectedProposalsPage() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderDocPage()
  updateActiveNavLink()
  loadDocContent('docs/rejected-proposals.adoc')
}

function renderAllAnchorsPage() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderDocPage()
  updateActiveNavLink()
  loadDocContent('docs/all-anchors.adoc')
}

function renderWorkflowPage() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderDocPage()
  updateActiveNavLink()
  loadDocContent('docs/spec-driven-workflow.adoc')
}

function renderBrownfieldPage() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderDocPage()
  updateActiveNavLink()
  loadDocContent('docs/brownfield-workflow.adoc')
}

function renderBrownfieldExperimentReportPage() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderDocPage()
  updateActiveNavLink()
  loadDocContent('docs/brownfield-experiment-report.adoc')
}

function renderBrownfieldFairComparisonPage() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderDocPage()
  updateActiveNavLink()
  loadDocContent('docs/brownfield-fair-comparison.adoc')
}

function renderSocraticRecoverySkillPage() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderDocPage()
  updateActiveNavLink()
  loadDocContent('docs/socratic-recovery-skill.adoc')
}

function renderArc42DocumentationSkillPage() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderDocPage()
  updateActiveNavLink()
  loadDocContent('docs/arc42-documentation-skill.adoc')
}

function renderCinematicDeckSkillPage() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderDocPage()
  updateActiveNavLink()
  loadDocContent('docs/cinematic-deck-skill.adoc')
}

function renderAnchorPriorTestPage() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderDocPage()
  updateActiveNavLink()
  loadDocContent('docs/anchor-prior-test.adoc')
}

function renderPriorTestsPage() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderDocPage()
  updateActiveNavLink()
  loadDocContent('docs/prior-tests.adoc')
}

function renderHarnessInventoryPage() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderDocPage()
  updateActiveNavLink()
  loadDocContent('docs/harness-inventory.adoc')
}

function renderTrainingDataPage() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderDocPage()
  updateActiveNavLink()
  loadDocContent('docs/training-data-vs-practice.adoc')
}

function renderPromptingUxPage() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderDocPage()
  updateActiveNavLink()
  loadDocContent('docs/prompting-ux-design.adoc')
}

function renderStyleGalleryPage() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderDocPage()
  updateActiveNavLink()
  loadDocContent('docs/style-gallery.adoc')
}

function renderContractsPageHandler() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderContractsPage()
  updateActiveNavLink()

  // Contracts must load to render the page; anchor titles only power the
  // in-text highlight aliases, so an anchors failure is non-fatal.
  Promise.allSettled([fetchContractsData(), fetchAnchorsData()]).then(
    ([contractsRes, anchorsRes]) => {
      if (contractsRes.status !== 'fulfilled') {
        console.error('Failed to load contracts:', contractsRes.reason)
        return
      }
      const anchorTitles = {}
      if (anchorsRes.status === 'fulfilled') {
        for (const a of anchorsRes.value || []) anchorTitles[a.id] = a.title
      }
      initContractsPage(contractsRes.value, anchorTitles)
    }
  )
}

function renderEvaluationsPage() {
  const pageContent = document.getElementById('page-content')
  if (!pageContent) return

  pageContent.innerHTML = renderDocPage()
  updateActiveNavLink()
  loadDocContent('docs/anchor-evaluations.adoc')
}

function updateActiveNavLink() {
  const currentRoute = getCurrentRouteSync()
  document.querySelectorAll('.nav-link').forEach((link) => {
    const route = link.dataset.route
    if (route === currentRoute) {
      link.classList.add('font-semibold', 'text-[var(--color-text)]')
      link.classList.remove('text-[var(--color-text-secondary)]')
    } else {
      link.classList.remove('font-semibold', 'text-[var(--color-text)]')
      link.classList.add('text-[var(--color-text-secondary)]')
    }
  })
}

function bindAnchorSelection() {
  document.removeEventListener('anchor-selected', handleAnchorSelection)
  document.addEventListener('anchor-selected', handleAnchorSelection)
}

function handleAnchorSelection(event) {
  const { anchorId } = event.detail
  // Navigate to the anchor route instead of opening the modal directly: the
  // URL then reflects the open anchor (deep-linkable, Back closes it), and the
  // router records it as a pageview so we can see which anchors are opened.
  navigate(`/anchor/${anchorId}`)
}

function initCardGridVisualization() {
  if (!appData) return

  const container = document.getElementById('main-content')
  if (container) {
    container.innerHTML = renderCardGrid(appData.categories, appData.anchors)
  }

  initCardGrid()
  updateAnchorCount(appData.anchors.length, appData.anchors.length)

  bindRoleFilter()
  bindSearchInput()

  // A search started on another route arrives here with the query still in
  // the header input — apply it as soon as the grid exists (#615).
  const pendingQuery = document.getElementById('header-search-input')?.value || ''
  if (pendingQuery.trim()) {
    triggerSearchIndexBuild()
    const mainSearch = document.getElementById('search-input')
    if (mainSearch) mainSearch.value = pendingQuery
    const roleId = document.getElementById('header-role-filter')?.value || ''
    applyCardFilters(roleId, pendingQuery)
  }
}

function bindRoleFilter() {
  const roleFilterIds = ['role-filter', 'header-role-filter']

  roleFilterIds.forEach((id) => {
    const roleFilter = document.getElementById(id)
    if (!roleFilter || !appData?.roles) return

    while (roleFilter.options.length > 1) {
      roleFilter.remove(1)
    }

    appData.roles.forEach((role) => {
      const option = document.createElement('option')
      option.value = role.id
      option.textContent = role.name
      roleFilter.appendChild(option)
    })

    roleFilter.onchange = (e) => {
      // Sync the other dropdown
      roleFilterIds.forEach((otherId) => {
        if (otherId !== id) {
          const other = document.getElementById(otherId)
          if (other) other.value = e.target.value
        }
      })
      const searchQuery =
        document.getElementById('header-search-input')?.value ||
        document.getElementById('search-input')?.value ||
        ''
      applyCardFilters(e.target.value, searchQuery)
    }
  })
}

function bindSearchInput() {
  const searchInputIds = ['search-input', 'header-search-input']

  searchInputIds.forEach((id) => {
    const searchInput = document.getElementById(id)
    if (!searchInput) return

    searchInput.oninput = (e) => {
      const query = e.target.value
      // Sync the other search input
      searchInputIds.forEach((otherId) => {
        if (otherId !== id) {
          const other = document.getElementById(otherId)
          if (other) other.value = query
        }
      })
      if (query.trim()) {
        triggerSearchIndexBuild()
      }
      const roleId =
        document.getElementById('header-role-filter')?.value ||
        document.getElementById('role-filter')?.value ||
        ''
      applyCardFilters(roleId, query)
    }
  })
}

function populateHeaderRoleFilter() {
  const roleFilter = document.getElementById('header-role-filter')
  if (!roleFilter || !appData?.roles) return

  while (roleFilter.options.length > 1) {
    roleFilter.remove(1)
  }

  appData.roles.forEach((role) => {
    const option = document.createElement('option')
    option.value = role.id
    option.textContent = role.name
    roleFilter.appendChild(option)
  })

  roleFilter.onchange = (e) => {
    // Sync the main content dropdown if it exists
    const mainFilter = document.getElementById('role-filter')
    if (mainFilter) mainFilter.value = e.target.value

    const searchQuery = document.getElementById('header-search-input')?.value || ''
    applyCardFilters(e.target.value, searchQuery)
  }
}

function bindHeaderSearchInput() {
  const searchInput = document.getElementById('header-search-input')
  if (!searchInput) return

  searchInput.oninput = (e) => {
    const query = e.target.value

    if (query.trim()) {
      triggerSearchIndexBuild()
    }

    // Sync the main content search input if it exists
    const mainSearch = document.getElementById('search-input')
    if (mainSearch) mainSearch.value = query

    const roleId = document.getElementById('header-role-filter')?.value || ''
    applyCardFilters(roleId, query)
  }
}

function bindThemeToggle() {
  document.querySelectorAll('#theme-toggle, #theme-toggle-mobile').forEach((toggle) => {
    toggle.addEventListener('click', () => {
      toggleTheme()
      updateThemeIcon()
    })
  })
}

function updateThemeIcon() {
  const isDark = currentTheme() === 'dark'
  const ariaKey = isDark ? 'header.themeToggle.light' : 'header.themeToggle.dark'

  document.querySelectorAll('#theme-icon-moon, #theme-icon-moon-mobile').forEach((el) => {
    el.classList.toggle('hidden', isDark)
  })
  document.querySelectorAll('#theme-icon-sun, #theme-icon-sun-mobile').forEach((el) => {
    el.classList.toggle('hidden', !isDark)
  })
  document.querySelectorAll('#theme-toggle, #theme-toggle-mobile').forEach((el) => {
    el.setAttribute('aria-label', i18n.t(ariaKey))
    el.dataset.i18nAria = ariaKey
  })
}

function bindLanguageToggle() {
  document.querySelectorAll('#lang-toggle, #lang-toggle-mobile').forEach((toggle) => {
    toggle.addEventListener('click', () => {
      i18n.toggleLang()
      const label = i18n.currentLang() === 'en' ? 'DE' : 'EN'
      document.querySelectorAll('#lang-toggle, #lang-toggle-mobile').forEach((el) => {
        el.textContent = label
      })
    })
  })

  document.addEventListener('langchange', handleLanguageChange)
}

function handleLanguageChange() {
  // The router switches the language on /de/ URLs without the toggle (#922).
  applyTranslations()
  updateThemeIcon()

  // Keep the toggle label correct for programmatic language switches too
  // (e.g. the router switching to German on a /de/<route> URL).
  const langLabel = i18n.currentLang() === 'en' ? 'DE' : 'EN'
  document.querySelectorAll('#lang-toggle, #lang-toggle-mobile').forEach((el) => {
    el.textContent = langLabel
  })

  // The intros stay in the DOM under an open anchor modal (#869).
  updateCategoryIntros(i18n.currentLang())

  const currentRoute = getCurrentRouteSync()

  if (currentRoute === '/about') {
    loadDocContent('docs/about.adoc')
  } else if (currentRoute === '/contributing') {
    loadDocContent('CONTRIBUTING.adoc')
  } else if (currentRoute === '/changelog') {
    loadDocContent('docs/changelog.adoc')
  } else if (currentRoute === '/agentskill') {
    loadDocContent('docs/agentskill.adoc')
  } else if (currentRoute === '/rejected-proposals') {
    loadDocContent('docs/rejected-proposals.adoc')
  } else if (currentRoute === '/all-anchors') {
    loadDocContent('docs/all-anchors.adoc')
  } else if (currentRoute === '/spec-driven-development') {
    loadDocContent('docs/spec-driven-workflow.adoc')
  } else if (currentRoute === '/brownfield') {
    loadDocContent('docs/brownfield-workflow.adoc')
  } else if (currentRoute === '/brownfield-experiment-report') {
    loadDocContent('docs/brownfield-experiment-report.adoc')
  } else if (currentRoute === '/brownfield-fair-comparison') {
    loadDocContent('docs/brownfield-fair-comparison.adoc')
  } else if (currentRoute === '/socratic-recovery-skill') {
    loadDocContent('docs/socratic-recovery-skill.adoc')
  } else if (currentRoute === '/arc42-documentation-skill') {
    loadDocContent('docs/arc42-documentation-skill.adoc')
  } else if (currentRoute === '/cinematic-deck-skill') {
    loadDocContent('docs/cinematic-deck-skill.adoc')
  } else if (currentRoute === '/anchor-prior-test') {
    loadDocContent('docs/anchor-prior-test.adoc')
  } else if (currentRoute === '/prior-tests') {
    loadDocContent('docs/prior-tests.adoc')
  } else if (currentRoute === '/harness-inventory') {
    loadDocContent('docs/harness-inventory.adoc')
  } else if (currentRoute === '/training-data-vs-practice') {
    loadDocContent('docs/training-data-vs-practice.adoc')
  } else if (currentRoute === '/style-gallery') {
    loadDocContent('docs/style-gallery.adoc')
  } else if (currentRoute === '/prompting-ux-design') {
    loadDocContent('docs/prompting-ux-design.adoc')
  } else if (currentRoute === '/contracts') {
    renderContractsPageHandler()
  } else if (currentRoute === '/') {
    initCardGridVisualization()
  }

  const modal = document.getElementById('anchor-modal')
  if (modal && !modal.classList.contains('hidden')) {
    const currentAnchor = modal.dataset.currentAnchor
    if (currentAnchor) {
      getAnchorModalModule().then(({ loadAnchorContent }) => loadAnchorContent(currentAnchor))
    }
  }
}

function bindOnboardingButton() {
  document.querySelectorAll('#onboarding-info-btn, #onboarding-info-btn-mobile').forEach((btn) => {
    btn.addEventListener('click', () => showOnboarding())
  })
}

function bindMoreMenu() {
  const toggle = document.getElementById('more-menu-toggle')
  const dropdown = document.getElementById('more-menu-dropdown')
  if (!toggle || !dropdown) return

  toggle.addEventListener('click', (e) => {
    e.stopPropagation()
    dropdown.classList.toggle('hidden')
  })

  // Close on click outside
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#more-menu-container')) {
      dropdown.classList.add('hidden')
    }
  })

  // Close on nav link click
  dropdown.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => {
      dropdown.classList.add('hidden')
    })
  })
}

function bindMobileMenu() {
  const menuToggle = document.getElementById('mobile-menu-toggle')
  const mobileMenu = document.getElementById('mobile-menu')

  if (!menuToggle || !mobileMenu) return

  menuToggle.addEventListener('click', () => {
    const isExpanded = menuToggle.getAttribute('aria-expanded') === 'true'
    menuToggle.setAttribute('aria-expanded', String(!isExpanded))
    mobileMenu.classList.toggle('hidden')
  })

  const mobileNavLinks = document.querySelectorAll('.mobile-nav-link')
  mobileNavLinks.forEach((link) => {
    link.addEventListener('click', () => {
      menuToggle.setAttribute('aria-expanded', 'false')
      mobileMenu.classList.add('hidden')
    })
  })

  document.addEventListener('click', (e) => {
    if (!menuToggle.contains(e.target) && !mobileMenu.contains(e.target)) {
      if (!mobileMenu.classList.contains('hidden')) {
        menuToggle.setAttribute('aria-expanded', 'false')
        mobileMenu.classList.add('hidden')
      }
    }
  })
}

document.addEventListener('DOMContentLoaded', initApp)
