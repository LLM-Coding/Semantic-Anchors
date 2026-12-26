#!/usr/bin/env node
/**
 * Pre-render AsciiDoc documentation pages to HTML for the website build.
 *
 * Runs as a prebuild step so the browser never needs to load asciidoctor.js
 * for doc pages. Individual anchor files (used by the modal) are still
 * rendered client-side via anchor-modal.js.
 *
 * Output:
 *   website/public/docs/about.html
 *   website/public/docs/about.de.html   (if source exists)
 *   website/public/CONTRIBUTING.html
 *   website/public/CONTRIBUTING.de.html (if source exists)
 *   website/public/docs/changelog.html
 *   website/public/docs/all-anchors.html
 *
 * Usage: node scripts/render-docs.js
 */

const fs = require('fs')
const path = require('path')
const { loadFile } = require('@asciidoctor/core')
const { getAnchorDefinition } = require('./lib/anchor-definition')
const { injectByline } = require('./lib/byline')
const { lazyImages } = require('./lib/lazy-images')
const { hideSectionAnchors } = require('./lib/section-anchors')
const { exampleImageHtml, exampleImageFor } = require('./lib/example-image')
const { rewriteAnchorXrefs } = require('./lib/anchor-xrefs')

const ROOT = path.join(__dirname, '..')

/** Minimal HTML escape for text injected into rendered fragments. */
function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Build the crawlable "direct answer" block for an anchor (#580): a concise,
 * standalone definition LLM/AI-overview crawlers can quote verbatim. Returns ''
 * when no definition is available, so the fragment is unchanged.
 */
function answerBlockHtml(anchorFileRel) {
  const def = getAnchorDefinition(anchorFileRel)
  if (!def) return ''
  return (
    `<div class="anchor-answer" data-answer-block data-answer-source="${def.source}">` +
    `<p>${escapeHtml(def.text)}</p>` +
    `</div>\n`
  )
}

const OPTS = {
  safe: 'safe',
  attributes: {
    showtitle: true,
    'source-highlighter': 'highlight.js',
    icons: 'font',
    sectanchors: true,
    idprefix: '',
    idseparator: '-',
  },
}

/**
 * Extract the AsciiDoc-generated `<div id="toc">...</div>` block from the
 * rendered HTML. Returns `{ toc, body }` where `toc` is the TOC HTML (or
 * `null` if the doc has no TOC) and `body` is the HTML with the TOC removed.
 *
 * AsciiDoctor outputs the TOC as a single `<div id="toc" class="toc">` (or
 * `class="toc2"` for `:toc: left`). We depth-count `<div>` open/close tags
 * so a TOC with arbitrarily nested ULs is removed cleanly.
 *
 * Splitting the TOC out at build time lets doc-page.js render it in its own
 * sticky sidebar slot instead of inline at the top of the body.
 */
function extractToc(html) {
  const startMatch = html.match(/<div[^>]*\sid="toc"[^>]*>/)
  if (!startMatch) return { toc: null, body: html }
  const start = startMatch.index
  let depth = 1
  let pos = start + startMatch[0].length
  while (pos < html.length && depth > 0) {
    const nextOpen = html.indexOf('<div', pos)
    const nextClose = html.indexOf('</div>', pos)
    if (nextClose === -1) return { toc: null, body: html }
    if (nextOpen !== -1 && nextOpen < nextClose) {
      depth++
      pos = nextOpen + 4
    } else {
      depth--
      pos = nextClose + 6
    }
  }
  if (depth !== 0) return { toc: null, body: html }
  return { toc: html.slice(start, pos), body: html.slice(0, start) + html.slice(pos) }
}

/**
 * Render a single AsciiDoc file to HTML.
 * Uses safe:'safe' so include:: directives are resolved from the filesystem.
 * If the rendered HTML contains an AsciiDoc TOC, it is extracted into a
 * sidecar `<basename>.toc.html` file so doc-page.js can render it in its
 * own sidebar slot.
 */
/**
 * Rewrite legacy hash-router links (href="#/anchor/x", href="#/about", …)
 * that authors used in the .adoc sources to real clean URLs, so the
 * pre-rendered pages are navigable without JavaScript and crawlable (#599).
 * In-page TOC/section links (href="#section-id", no slash) stay untouched.
 * With JS the router intercepts the clean URLs for SPA navigation.
 */
function rewriteLegacyHashLinks(html) {
  return html.replace(/href="#\//g, 'href="/Semantic-Anchors/')
}

async function renderFile(
  srcPath,
  destPath,
  quiet = false,
  prependHtml = '',
  transform = (h) => h,
  appendHtml = () => ''
) {
  if (!fs.existsSync(srcPath)) return
  try {
    fs.mkdirSync(path.dirname(destPath), { recursive: true })
    // loadFile (not convertFile) so we can read the document header metadata
    // (author, revision date) that embedded-mode rendering otherwise drops.
    const doc = await loadFile(srcPath, OPTS)
    // getAuthor()/getRevisionDate() return null when the source has no
    // author/date, so normalize to trimmed strings.
    const author = String(doc.getAuthor() || '').trim()
    const revdate = String(doc.getRevisionDate() || '').trim()
    const html = hideSectionAnchors(injectByline(String(await doc.convert()), author, revdate))
    const { toc, body } = extractToc(transform(rewriteLegacyHashLinks(html)))
    fs.writeFileSync(destPath, prependHtml + body + appendHtml(doc), 'utf-8')
    if (!quiet) console.log(`Rendered: ${path.relative(ROOT, destPath)}`)
    const tocPath = destPath.replace(/\.html$/, '.toc.html')
    if (toc) {
      fs.writeFileSync(tocPath, toc, 'utf-8')
      if (!quiet) console.log(`Rendered: ${path.relative(ROOT, tocPath)}`)
    } else if (fs.existsSync(tocPath)) {
      fs.unlinkSync(tocPath)
    }
  } catch (err) {
    console.error(`Failed to render ${path.relative(ROOT, srcPath)}:`, err.message)
    process.exit(1)
  }
}

async function main() {
  const WEB_DOCS = path.join(ROOT, 'website/public/docs')
  const WEB_PUBLIC = path.join(ROOT, 'website/public')

  await renderFile(path.join(ROOT, 'docs/about.adoc'), path.join(WEB_DOCS, 'about.html'))
  await renderFile(path.join(ROOT, 'docs/about.de.adoc'), path.join(WEB_DOCS, 'about.de.html'))

  await renderFile(path.join(ROOT, 'CONTRIBUTING.adoc'), path.join(WEB_PUBLIC, 'CONTRIBUTING.html'))
  // The German CONTRIBUTING source is docs/CONTRIBUTING.de.adoc — the file
  // contributors actually maintain. It is the translation counterpart of the
  // root CONTRIBUTING.adoc, so both sources sit next to their siblings in the
  // repo rather than in the build output directory.
  await renderFile(
    path.join(ROOT, 'docs/CONTRIBUTING.de.adoc'),
    path.join(WEB_PUBLIC, 'CONTRIBUTING.de.html')
  )

  await renderFile(path.join(ROOT, 'docs/changelog.adoc'), path.join(WEB_DOCS, 'changelog.html'))

  await renderFile(path.join(ROOT, 'docs/agentskill.adoc'), path.join(WEB_DOCS, 'agentskill.html'))
  await renderFile(
    path.join(ROOT, 'docs/agentskill.de.adoc'),
    path.join(WEB_DOCS, 'agentskill.de.html')
  )

  await renderFile(
    path.join(ROOT, 'docs/rejected-proposals.adoc'),
    path.join(WEB_DOCS, 'rejected-proposals.html')
  )
  await renderFile(
    path.join(ROOT, 'docs/rejected-proposals.de.adoc'),
    path.join(WEB_DOCS, 'rejected-proposals.de.html')
  )

  // all-anchors.adoc uses include:: directives — resolved automatically in Node.js
  await renderFile(
    path.join(ROOT, 'docs/all-anchors.adoc'),
    path.join(WEB_DOCS, 'all-anchors.html')
  )

  await renderFile(
    path.join(ROOT, 'docs/spec-driven-workflow.adoc'),
    path.join(WEB_DOCS, 'spec-driven-workflow.html')
  )

  await renderFile(
    path.join(ROOT, 'docs/brownfield-workflow.adoc'),
    path.join(WEB_DOCS, 'brownfield-workflow.html')
  )
  await renderFile(
    path.join(ROOT, 'docs/brownfield-workflow.de.adoc'),
    path.join(WEB_DOCS, 'brownfield-workflow.de.html')
  )

  await renderFile(
    path.join(ROOT, 'docs/brownfield-experiment-report.adoc'),
    path.join(WEB_DOCS, 'brownfield-experiment-report.html')
  )

  await renderFile(
    path.join(ROOT, 'docs/brownfield-fair-comparison.adoc'),
    path.join(WEB_DOCS, 'brownfield-fair-comparison.html')
  )

  await renderFile(
    path.join(ROOT, 'docs/socratic-recovery-skill.adoc'),
    path.join(WEB_DOCS, 'socratic-recovery-skill.html')
  )

  await renderFile(
    path.join(ROOT, 'docs/arc42-documentation-skill.adoc'),
    path.join(WEB_DOCS, 'arc42-documentation-skill.html')
  )
  await renderFile(
    path.join(ROOT, 'docs/arc42-documentation-skill.de.adoc'),
    path.join(WEB_DOCS, 'arc42-documentation-skill.de.html')
  )

  await renderFile(
    path.join(ROOT, 'docs/cinematic-deck-skill.adoc'),
    path.join(WEB_DOCS, 'cinematic-deck-skill.html')
  )
  await renderFile(
    path.join(ROOT, 'docs/cinematic-deck-skill.de.adoc'),
    path.join(WEB_DOCS, 'cinematic-deck-skill.de.html')
  )

  await renderFile(
    path.join(ROOT, 'docs/anchor-prior-test.adoc'),
    path.join(WEB_DOCS, 'anchor-prior-test.html')
  )
  await renderFile(
    path.join(ROOT, 'docs/anchor-prior-test.de.adoc'),
    path.join(WEB_DOCS, 'anchor-prior-test.de.html')
  )

  await renderFile(
    path.join(ROOT, 'docs/prior-tests.adoc'),
    path.join(WEB_DOCS, 'prior-tests.html')
  )
  await renderFile(
    path.join(ROOT, 'docs/prior-tests.de.adoc'),
    path.join(WEB_DOCS, 'prior-tests.de.html')
  )

  await renderFile(
    path.join(ROOT, 'docs/harness-inventory.adoc'),
    path.join(WEB_DOCS, 'harness-inventory.html')
  )

  await renderFile(
    path.join(ROOT, 'docs/training-data-vs-practice.adoc'),
    path.join(WEB_DOCS, 'training-data-vs-practice.html')
  )
  // Article (#867)
  await renderFile(
    path.join(ROOT, 'docs/prompting-ux-design.adoc'),
    path.join(WEB_DOCS, 'prompting-ux-design.html')
  )
  await renderFile(
    path.join(ROOT, 'docs/prompting-ux-design.de.adoc'),
    path.join(WEB_DOCS, 'prompting-ux-design.de.html')
  )
  // Generated by scripts/generate-style-gallery.js (#872)
  await renderFile(
    path.join(ROOT, 'docs/style-gallery.adoc'),
    path.join(WEB_DOCS, 'style-gallery.html'),
    false,
    '',
    lazyImages
  )
  await renderFile(
    path.join(ROOT, 'docs/style-gallery.de.adoc'),
    path.join(WEB_DOCS, 'style-gallery.de.html'),
    false,
    '',
    lazyImages
  )
  await renderFile(
    path.join(ROOT, 'docs/socratic-recovery-skill.de.adoc'),
    path.join(WEB_DOCS, 'socratic-recovery-skill.de.html')
  )

  await renderFile(
    path.join(ROOT, 'docs/anchor-evaluations.adoc'),
    path.join(WEB_DOCS, 'anchor-evaluations.html')
  )
  await renderFile(
    path.join(ROOT, 'docs/spec-driven-workflow.de.adoc'),
    path.join(WEB_DOCS, 'spec-driven-workflow.de.html')
  )

  // Render every anchor (EN + DE) to its own fragment for the pre-rendered
  // /anchor/<id> and /de/anchor/<id> pages (#597). ~315 small documents;
  // logged as a single summary line to keep the build output readable.
  const ANCHORS_SRC = path.join(ROOT, 'docs/anchors')
  const ANCHORS_OUT = path.join(WEB_DOCS, 'anchors')
  const anchorSources = fs
    .readdirSync(ANCHORS_SRC)
    .filter((f) => f.endsWith('.adoc') && !f.startsWith('_'))
  const anchorIds = new Set(
    anchorSources.filter((f) => !f.endsWith('.de.adoc')).map((f) => f.replace(/\.adoc$/, ''))
  )
  const germanIds = new Set(
    anchorSources.filter((f) => f.endsWith('.de.adoc')).map((f) => f.replace(/\.de\.adoc$/, ''))
  )
  let anchorFragments = 0
  for (const file of fs.readdirSync(ANCHORS_SRC).sort()) {
    if (!file.endsWith('.adoc')) continue
    // Cross-references <<id,text>> point at the pre-rendered anchor pages (#860).
    const lang = file.endsWith('.de.adoc') ? 'de' : 'en'
    await renderFile(
      path.join(ANCHORS_SRC, file),
      path.join(ANCHORS_OUT, file.replace(/\.adoc$/, '.html')),
      true,
      answerBlockHtml(`docs/anchors/${file}`),
      (html) => rewriteAnchorXrefs(html, { lang, anchorIds, germanIds }),
      // Example image below the anchor text, like in the modal; '' without one.
      // The file name comes from the English anchor (validated by extract-metadata).
      (doc) =>
        exampleImageHtml(
          exampleImageFor(path.join(ANCHORS_SRC, file)),
          String(doc.getDocumentTitle({ sanitize: true }) || ''),
          lang
        )
    )
    anchorFragments++
  }
  console.log(`Rendered: ${anchorFragments} anchor fragments to website/public/docs/anchors/`)

  // Render contracts page from JSON
  require('./render-contracts.js')

  // Copy evaluation report (self-contained HTML)
  const evalReport = path.join(ROOT, 'evaluations/report.html')
  if (fs.existsSync(evalReport)) {
    fs.copyFileSync(evalReport, path.join(WEB_PUBLIC, 'evaluation-report.html'))
    console.log(`Copied: ${path.relative(ROOT, path.join(WEB_PUBLIC, 'evaluation-report.html'))}`)
  }

  // Copy diagrams referenced by the docs
  for (const diagram of [
    'workflow-diagram.svg',
    'landmark-regions.svg',
    'landmark-regions.de.svg',
  ]) {
    const source = path.join(ROOT, 'docs', diagram)
    if (fs.existsSync(source)) {
      fs.copyFileSync(source, path.join(WEB_DOCS, diagram))
      console.log(`Copied: ${path.relative(ROOT, path.join(WEB_DOCS, diagram))}`)
    }
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
