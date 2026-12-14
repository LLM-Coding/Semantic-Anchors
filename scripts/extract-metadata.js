#!/usr/bin/env node

/**
 * extract-metadata.js
 *
 * Extracts metadata from AsciiDoc anchor files and generates JSON for the website.
 *
 * Usage: node scripts/extract-metadata.js
 */

const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')
const { load } = require('@asciidoctor/core')
const { getAnchorDefinition } = require('./lib/anchor-definition')
const { isSafeExampleImage } = require('./lib/example-image')

// Paths
const REPO_ROOT = path.join(__dirname, '..')
const ANCHORS_DIR = path.join(__dirname, '..', 'docs', 'anchors')
const OUTPUT_DIR = path.join(__dirname, '..', 'website', 'public', 'data')

/**
 * Map each anchor id to the ISO date its .adoc was first added to git (#652),
 * so the website can flag recently-added anchors. One `git log` call over the
 * anchors dir, oldest-first, recording the first add event per file. Returns an
 * empty map when git history is unavailable (no repo, or a shallow CI checkout)
 * — callers then simply omit `addedAt` and render no "new" badge.
 */
function buildAddedAtMap() {
  const map = {}
  let out
  try {
    out = execFileSync(
      'git',
      [
        'log',
        '--diff-filter=A',
        '--reverse',
        '--format=%x00%aI',
        '--name-only',
        '--',
        'docs/anchors',
      ],
      { cwd: REPO_ROOT, encoding: 'utf-8', maxBuffer: 32 * 1024 * 1024 }
    )
  } catch {
    return map // not a git repo, git missing, etc.
  }
  let currentDate = null
  for (const line of out.split('\n')) {
    if (line.startsWith('\0')) {
      currentDate = line.slice(1).trim()
    } else if (line.startsWith('docs/anchors/') && line.endsWith('.adoc')) {
      const base = path.basename(line, '.adoc')
      if (base.match(/\.\w{2}$/)) continue // skip language variants (e.g. x.de)
      if (!map[base] && currentDate) map[base] = currentDate // first (oldest) add wins
    }
  }
  return map
}

// Ensure output directory exists
if (!fs.existsSync(OUTPUT_DIR)) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true })
}

/**
 * Decode HTML entities to plain Unicode characters
 */
function decodeHtmlEntities(str) {
  if (!str) return str
  const named = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    rsquo: '\u2019',
    lsquo: '\u2018',
    rdquo: '\u201d',
    ldquo: '\u201c',
    mdash: '\u2014',
    ndash: '\u2013',
    nbsp: '\u00a0',
    hellip: '\u2026',
  }
  return str.replace(/&#(\d+);|&([a-z]+);/gi, (match, num, name) => {
    if (num) return String.fromCharCode(parseInt(num, 10))
    return named[name] || match
  })
}

/**
 * Parse a single anchor file
 */
async function parseAnchorFile(filePath) {
  const content = fs.readFileSync(filePath, 'utf-8')
  const doc = await load(content, { safe: 'safe', attributes: { 'skip-front-matter': true } })

  // Extract attributes
  const attributes = doc.getAttributes()
  const id = path.basename(filePath, '.adoc')
  const title = decodeHtmlEntities(doc.getDocumentTitle())

  // Parse comma-separated attributes
  const parseList = (attr) => {
    if (!attr) return []
    return attr
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0)
  }

  const anchor = {
    id,
    title: title || id,
    categories: parseList(attributes.categories),
    roles: parseList(attributes.roles),
    related: parseList(attributes.related),
    proponents: parseList(attributes.proponents),
    tags: parseList(attributes.tags),
    filePath: `docs/anchors/${id}.adoc`,
  }

  // Umbrella anchor support
  const subAnchors = parseList(attributes['sub-anchors'])
  if (subAnchors.length > 0) anchor.subAnchors = subAnchors

  const umbrellaAttr = attributes.umbrella
  if (umbrellaAttr) anchor.umbrella = umbrellaAttr.trim()

  const tierAttr = attributes.tier
  if (tierAttr) anchor.tier = parseInt(tierAttr, 10)

  // Prior-test provenance: the date the tier was measured with the anchor-prior-test
  // skill rather than judged. The date is the key into the prior-test register, which
  // holds the resolved model identifiers and the evidence. Absent means "not tested",
  // which is a statement about our records, not about the term.
  const priorTestAttr = attributes['prior-test']
  if (priorTestAttr) anchor.priorTest = priorTestAttr.trim()

  // Which models the anchor was tested on, and what came out — a fact, unlike the
  // tier, which is a judgement and stays out of the UI. Both halves matter: a model
  // that was tested and showed no effect is a different statement from one that was
  // never tried, and listing only the successes would hide that difference. Written
  // as `model=yes|no` pairs; the run behind the date, with the resolved model
  // identifiers, lives in the prior-test register.
  const testedOn = parseList(attributes['tested-on'])
    .map((entry) => {
      const [model, result] = entry.split('=').map((part) => part.trim())
      if (!model || !result) return null
      return { model, works: result.toLowerCase() === 'yes' }
    })
    .filter(Boolean)
  if (testedOn.length > 0) anchor.testedOn = testedOn

  // Optional advisory: a short caution label for anchors whose activated framing
  // conflicts with their field's own consensus (#624). The detail/source lives in
  // the anchor's Criticism / Current Status section (SSOT); this is only the flag.
  const advisoryAttr = attributes.advisory
  if (advisoryAttr) anchor.advisory = decodeHtmlEntities(advisoryAttr.trim())

  // Optional example image for the detail view: a plain file name inside
  // website/public/examples/. Validated below so a typo fails the build instead
  // of shipping a broken image. Not called `:example-image:`: the AsciiDoc linter
  // reads `image: <file>` inside that name as an inline image macro.
  const exampleImageAttr = attributes['example-screenshot']
  if (exampleImageAttr) anchor.exampleImage = exampleImageAttr.trim()

  // Curated direct-answer definition (#580): a standalone "What is X?" sentence.
  // Use the shared resolver so the cleaning/validation matches the crawlable
  // answer block and the JSON-LD exactly — but keep only the *curated* value, so
  // the modal lead never duplicates the Core-Concept text it renders below.
  const def = getAnchorDefinition(anchor.filePath)
  if (def && def.source === 'curated') anchor.definition = decodeHtmlEntities(def.text)

  // Validation
  const errors = []
  const warnings = []

  if (!anchor.title || anchor.title === id) {
    errors.push(`Missing or invalid title`)
  }
  if (anchor.categories.length === 0) {
    warnings.push(`Missing :categories: attribute`)
  }
  if (anchor.roles.length === 0) {
    errors.push(`Missing :roles: attribute`)
  }
  if (anchor.proponents.length === 0) {
    warnings.push(`Missing :proponents: attribute`)
  }
  if (anchor.exampleImage) {
    if (!isSafeExampleImage(anchor.exampleImage)) {
      errors.push(
        `Invalid :example-screenshot: "${anchor.exampleImage}" (plain file name expected)`
      )
    } else if (
      !fs.existsSync(
        path.join(__dirname, '..', 'website', 'public', 'examples', anchor.exampleImage)
      )
    ) {
      errors.push(
        `:example-screenshot: file website/public/examples/${anchor.exampleImage} not found`
      )
    }
  }

  if (errors.length > 0) {
    return { anchor, errors, warnings }
  }

  return { anchor, errors: null, warnings: warnings.length > 0 ? warnings : null }
}

/**
 * Generate categories data from anchors
 */
function generateCategoriesData(anchors) {
  const categoryMap = new Map()

  anchors.forEach((anchor) => {
    anchor.categories.forEach((categoryId) => {
      if (!categoryMap.has(categoryId)) {
        categoryMap.set(categoryId, {
          id: categoryId,
          name: categoryIdToName(categoryId),
          anchors: [],
        })
      }
      categoryMap.get(categoryId).anchors.push(anchor.id)
    })
  })

  return Array.from(categoryMap.values()).sort((a, b) => a.id.localeCompare(b.id))
}

/**
 * Generate roles data from anchors
 */
function generateRolesData(anchors) {
  const roleMap = new Map()

  anchors.forEach((anchor) => {
    anchor.roles.forEach((roleId) => {
      if (!roleMap.has(roleId)) {
        roleMap.set(roleId, {
          id: roleId,
          name: roleIdToName(roleId),
          name_de: roleIdToNameDe(roleId),
          anchors: [],
        })
      }
      roleMap.get(roleId).anchors.push(anchor.id)
    })
  })

  return Array.from(roleMap.values()).sort((a, b) => a.id.localeCompare(b.id))
}

/**
 * Convert category ID to human-readable name
 */
function categoryIdToName(id) {
  const names = {
    'testing-quality': 'Testing & Quality Practices',
    'architecture-design': 'Architecture & Design',
    'design-principles': 'Design Principles & Patterns',
    'requirements-engineering': 'Requirements Engineering',
    documentation: 'Documentation',
    'communication-presentation': 'Communication & Presentation',
    'decision-making-strategy': 'Decision Making & Strategy',
    'development-practices': 'Development Practices',
    'statistical-methods': 'Statistical Methods & Process Monitoring',
    'interaction-reasoning': 'Interaction & Reasoning Patterns',
    'ux-visual-design': 'UX & Visual Design',
    uncategorized: 'Uncategorized',
  }
  return (
    names[id] ||
    id
      .split('-')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ')
  )
}

/**
 * Convert role ID to human-readable name
 */
function roleIdToName(id) {
  const names = {
    'software-developer': 'Software Developer / Engineer',
    'software-architect': 'Software Architect',
    'qa-engineer': 'QA Engineer / Tester',
    'devops-engineer': 'DevOps Engineer',
    'product-owner': 'Product Owner / Product Manager',
    'business-analyst': 'Business Analyst / Requirements Engineer',
    'technical-writer': 'Technical Writer / Documentation Specialist',
    'ux-designer': 'UX Designer / Researcher',
    'data-scientist': 'Data Scientist / Statistician',
    consultant: 'Consultant / Coach',
    'team-lead': 'Team Lead / Engineering Manager',
    educator: 'Educator / Trainer',
    'data-protection-officer': 'Data Protection Officer',
    'legal-compliance': 'Legal / Compliance Counsel',
    'ethics-officer': 'Ethics Officer / AI Ethics Board',
  }
  return (
    names[id] ||
    id
      .split('-')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ')
  )
}

/**
 * Convert role ID to German human-readable name
 */
function roleIdToNameDe(id) {
  const names = {
    'software-developer': 'Softwareentwickler',
    'software-architect': 'Softwarearchitekt',
    'qa-engineer': 'QA-Engineer / Tester',
    'devops-engineer': 'DevOps-Engineer',
    'product-owner': 'Product Owner / Produktmanager',
    'business-analyst': 'Business Analyst / Anforderungsmanager',
    'technical-writer': 'Technischer Redakteur',
    'ux-designer': 'UX-Designer / UX-Researcher',
    'data-scientist': 'Datenanalyst / Statistiker / Datenarchitekt',
    consultant: 'Berater / Coach',
    'team-lead': 'Teamleiter / Engineering Manager',
    educator: 'Dozent / Trainer',
    'data-protection-officer': 'Datenschutzbeauftragter',
    'legal-compliance': 'Syndikusanwalt / Unternehmensjurist / Compliance-Beauftragter',
    'ethics-officer': 'Ethikbeauftragter / KI-Ethikgremium',
  }
  return (
    names[id] ||
    id
      .split('-')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ')
  )
}

/**
 * Generate metadata summary
 */
function generateMetadata(anchors, categories, roles) {
  return {
    generatedAt: new Date().toISOString(),
    version: '1.0.0',
    counts: {
      anchors: anchors.length,
      categories: categories.length,
      roles: roles.length,
    },
    statistics: {
      averageRolesPerAnchor: (
        anchors.reduce((sum, a) => sum + a.roles.length, 0) / anchors.length
      ).toFixed(2),
      averageCategoriesPerAnchor: (
        anchors.reduce((sum, a) => sum + a.categories.length, 0) / anchors.length
      ).toFixed(2),
      anchorsWithTags: anchors.filter((a) => a.tags.length > 0).length,
      anchorsWithRelated: anchors.filter((a) => a.related.length > 0).length,
    },
  }
}

/**
 * Main execution
 */
async function main() {
  console.log('🔍 Extracting metadata from anchor files...\n')

  // Read all anchor files (excluding language-specific versions like .de.adoc)
  const files = fs
    .readdirSync(ANCHORS_DIR)
    .filter((f) => f.endsWith('.adoc') && f !== '_template.adoc' && !f.match(/\.\w{2}\.adoc$/))
    .sort()

  console.log(`📂 Found ${files.length} anchor files\n`)

  // First-added dates from git, for the "recently added" badge (#652).
  const addedAt = buildAddedAtMap()

  // Parse all files
  const anchors = []
  const errors = []
  const warnings = []

  for (const file of files) {
    const filePath = path.join(ANCHORS_DIR, file)
    try {
      const result = await parseAnchorFile(filePath)

      if (result.errors) {
        errors.push({ file, issues: result.errors })
        console.log(`   ✗ ${file}: ${result.errors.join(', ')}`)
      } else {
        if (addedAt[result.anchor.id]) result.anchor.addedAt = addedAt[result.anchor.id]
        anchors.push(result.anchor)
        if (result.warnings) {
          warnings.push({ file, issues: result.warnings })
          console.log(`   ⚠️  ${file}: ${result.warnings.join(', ')}`)
        } else {
          console.log(`   ✓ ${file}`)
        }
      }
    } catch (error) {
      errors.push({ file, issues: [error.message] })
      console.error(`   ✗ ${file}: ${error.message}`)
    }
  }

  console.log('')

  // Exit if there are errors
  if (errors.length > 0) {
    console.error(
      `\n❌ Found ${errors.length} files with errors. Please fix them before continuing.\n`
    )
    errors.forEach(({ file, issues }) => {
      console.error(`   ${file}:`)
      issues.forEach((err) => console.error(`      - ${err}`))
    })
    process.exit(1)
  }

  // Show warnings summary
  if (warnings.length > 0) {
    console.log(`⚠️  ${warnings.length} files have warnings (non-blocking):\n`)
    warnings.forEach(({ file, issues }) => {
      console.log(`   ${file}: ${issues.join(', ')}`)
    })
    console.log('')
  }

  // Generate derived data
  console.log('📊 Generating derived data...')
  const categories = generateCategoriesData(anchors)
  const roles = generateRolesData(anchors)
  const metadata = generateMetadata(anchors, categories, roles)
  console.log(`   ✓ ${categories.length} categories`)
  console.log(`   ✓ ${roles.length} roles`)
  console.log('')

  // Write JSON files
  console.log('💾 Writing JSON files...')

  fs.writeFileSync(path.join(OUTPUT_DIR, 'anchors.json'), JSON.stringify(anchors, null, 2), 'utf-8')
  console.log(`   ✓ anchors.json (${anchors.length} anchors)`)

  fs.writeFileSync(
    path.join(OUTPUT_DIR, 'categories.json'),
    JSON.stringify(categories, null, 2),
    'utf-8'
  )
  console.log(`   ✓ categories.json (${categories.length} categories)`)

  fs.writeFileSync(path.join(OUTPUT_DIR, 'roles.json'), JSON.stringify(roles, null, 2), 'utf-8')
  console.log(`   ✓ roles.json (${roles.length} roles)`)

  fs.writeFileSync(
    path.join(OUTPUT_DIR, 'metadata.json'),
    JSON.stringify(metadata, null, 2),
    'utf-8'
  )
  console.log(`   ✓ metadata.json`)

  console.log('')
  console.log('✅ Metadata extraction complete!\n')
  console.log('📈 Statistics:')
  console.log(`   - Anchors: ${metadata.counts.anchors}`)
  console.log(`   - Categories: ${metadata.counts.categories}`)
  console.log(`   - Roles: ${metadata.counts.roles}`)
  console.log(`   - Avg roles per anchor: ${metadata.statistics.averageRolesPerAnchor}`)
  console.log(`   - Avg categories per anchor: ${metadata.statistics.averageCategoriesPerAnchor}`)
  console.log(`   - Anchors with tags: ${metadata.statistics.anchorsWithTags}`)
  console.log(`   - Anchors with related: ${metadata.statistics.anchorsWithRelated}`)
  console.log('')
  console.log(`📁 Output directory: ${OUTPUT_DIR}`)
}

// Run
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
