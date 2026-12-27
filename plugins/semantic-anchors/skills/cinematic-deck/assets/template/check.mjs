// Opens deck.html in a headless browser and measures what the Cinematic Deck contract asks for.
// Writes one picture per beat and sheet.png to check/. It cannot see whether a scene is good:
// look at the pictures.
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const SMALLEST = 30 // px on a stage of 1920 x 1080, the same limit as in style.css
const CONTRAST = 4.5 // WCAG 2.2 AA
const DARK = 70 // median brightness of the scene, 0 to 255; darker ones fade on a projector
const SIZE = { width: 1280, height: 720 }

const failures = []
const warnings = []
const fail = (where, what) => failures.push(`${where}: ${what}`)
const warn = (where, what) => warnings.push(`${where}: ${what}`)
const started = Date.now()

const browser = await launch()
const context = await browser.newContext({ viewport: SIZE })
rmSync('check', { recursive: true, force: true })
mkdirSync('check/middle', { recursive: true })

const beats = await checkBeats()
await Promise.all([checkBrokenScenes(), checkWithoutWebGL()])
await contactSheet(beats)
await browser.close()

for (const text of warnings) console.log(`WARN  ${text}`)
for (const text of failures) console.log(`FAIL  ${text}`)
console.log(
  `${beats.length} beats, ${failures.length} failures, ${warnings.length} warnings, ` +
    `${Math.round((Date.now() - started) / 1000)} s. Now look at check/sheet.png and check/*.png.`
)
console.log('Not measured here: 60 fps. Open deck.html?bench on the laptop you present with.')
process.exitCode = failures.length ? 1 : 0

// ------------------------------------------------------------------ browser

async function launch() {
  const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  const require = createRequire(import.meta.url)
  const attempts = [
    ['playwright', {}],
    ['playwright-core', { executablePath: process.env.CHROME_PATH }],
    ['playwright-core', { channel: 'chrome' }],
    ['playwright-core', { channel: 'msedge' }],
    ['playwright-core', { channel: 'chromium' }],
  ]
  for (const [name, options] of attempts) {
    if ('executablePath' in options && !options.executablePath) continue
    try {
      return await require(name).chromium.launch({ args, ...options })
    } catch {
      // not installed: try the next one
    }
  }
  console.error('No Chrome, Edge or Chromium found. Set CHROME_PATH to the browser to use.')
  process.exit(2)
}

async function open(query) {
  const page = await context.newPage()
  const log = { requests: [], errors: [] }
  page.on('request', (r) => /^(file|data|blob):/.test(r.url()) || log.requests.push(r.url()))
  page.on('pageerror', (e) => log.errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && log.errors.push(m.text()))
  await page.goto(`${pathToFileURL('deck.html')}?check${query}`)
  await page.evaluate(() => window.deck.ready)
  return { page, log }
}

/** Draw one moment. Without a time, the end of the beat. Only numbers go to the browser. */
function show(page, { slide, beat }, t, handle) {
  return page.evaluate(([s, b, t, h]) => window.deck.show(s, b, t, h), [slide, beat, t, handle])
}

// ------------------------------------------------------------------ every beat

async function checkBeats() {
  const { page, log } = await open('')
  const list = await page.evaluate(() =>
    window.deck.beats.map(([slide, beat]) => ({
      slide,
      beat,
      ...window.deck.deck.slides[slide].beats[beat],
      handle: window.deck.deck.slides[slide].handle?.beat === beat,
    }))
  )
  const press = (key) =>
    page.keyboard.press(key).then(() =>
      page.evaluate(() => {
        window.deck.line.settle()
        window.deck.draw()
      })
    )
  const middle = (b) => show(page, b, (b.seconds ?? 4) / 2)
  const end = (b) => show(page, b)

  // forward, with a picture in the middle and at the end of every beat
  for (const [i, b] of list.entries()) {
    b.name = `${b.slide + 1}.${b.beat + 1}`
    if (i > 0) await press('ArrowRight')
    else await end(b)
    b.end = await page.screenshot({ path: `check/${b.name}.png` })
    await checkPicture(page, b)
    await middle(b)
    b.middle = await page.screenshot({ path: `check/middle/${b.name}.png` })
    // things are on the move here, so an overlap is a warning and not a failure
    await checkTexts(page, b.name, (where, what) => {
      if (!failures.includes(`${where}: ${what}`)) warn(`${where} in the middle`, what)
    })
    await end(b)
    if (b.handle) await checkHandle(page, b)
    if (i > 0 && b.line === list[i - 1].line) fail(b.name, 'shows the same line as the beat before')
    if (/\d/.test(b.line) && !b.source) warn(b.name, 'names a figure without a source')
  }

  // backward: the same moments must give the same pictures
  for (const [i, b] of [...list.entries()].reverse()) {
    if (i < list.length - 1) await press('ArrowLeft')
    if (await differ(page, b.end, await page.screenshot()))
      fail(b.name, 'looks different on the way back')
    await middle(b)
    if (await differ(page, b.middle, await page.screenshot()))
      fail(b.name, 'looks different in the middle when played backward')
    await end(b)
  }

  const storyboard = existsSync('storyboard.md') ? readFileSync('storyboard.md', 'utf8') : ''
  for (const b of list) {
    const row = storyboard.split('\n').find((r) => r.split('|')[1]?.trim() === b.name)
    if (!row) fail(b.name, 'has no row in storyboard.md')
    else if (!row.includes(b.line)) warn(b.name, 'has another line in storyboard.md than on screen')
  }
  if (!list.some((b) => b.handle)) fail('deck', 'has no handle that the speaker can drag')
  for (const url of log.requests) fail('deck', `asks the network for ${url}`)
  for (const text of new Set(log.errors)) fail('deck', `error in the page: ${text}`)
  for (const text of await page.evaluate(() => window.deck.problems)) fail('deck', text)
  await page.close()
  return list
}

/**
 * True if two pictures differ visibly. A few pixels at the edge of a letter do not count, but a
 * faint change over a larger area does.
 */
async function differ(page, one, two) {
  if (one.equals(two)) return false
  const [strong, faint] = await page.evaluate(
    async (pictures) => {
      const [a, b] = await Promise.all(
        pictures.map(async (png) => {
          const image = new Image()
          image.src = `data:image/png;base64,${png}`
          await image.decode()
          const paint = new OffscreenCanvas(image.width, image.height).getContext('2d')
          paint.drawImage(image, 0, 0)
          return paint.getImageData(0, 0, image.width, image.height).data
        })
      )
      let [strong, faint] = [0, 0]
      for (let i = 0; i < a.length; i += 4) {
        const change = Math.max(...[0, 1, 2].map((c) => Math.abs(a[i + c] - b[i + c])))
        if (change > 24) strong += 1
        if (change > 2) faint += 1
      }
      return [strong, faint]
    },
    [one, two].map((png) => png.toString('base64'))
  )
  const pixels = SIZE.width * SIZE.height
  return strong > pixels / 10_000 || faint > pixels / 1000
}

async function checkPicture(page, b) {
  const brightness = await checkTexts(page, b.name, fail)
  if (brightness < DARK)
    warn(
      b.name,
      `is dark (${brightness.toFixed(0)} of 255, aim for ${DARK}): choose a brighter mood`
    )
  const subject = await page.evaluate(() => window.deck.subject())
  if (subject) {
    const [w, h] = [subject.right - subject.left, subject.bottom - subject.top]
    if (Math.max(w, h) < 0.4) warn(b.name, 'shows its subject very small: raise shot.fill')
    if (subject.seen < 0.5)
      warn(
        b.name,
        `hides ${Math.round((1 - subject.seen) * 100)} % of its subject behind other things`
      )
  }
}

/** Size, contrast and place of every text that is on screen now. Returns the scene's brightness. */
async function checkTexts(page, where, report) {
  const texts = await page.evaluate(readTexts)
  const hide = await page.addStyleTag({
    content: 'body * { color: transparent !important; caret-color: transparent !important }',
  })
  const background = await page.screenshot()
  await hide.evaluate((el) => el.remove())
  const { brightness, contrast } = await page.evaluate(readPixels, {
    png: background.toString('base64'),
    texts,
  })
  for (const [i, t] of texts.entries()) {
    const what = `"${t.text.slice(0, 40)}"`
    const size = (t.size * 1080) / SIZE.height
    if (size < SMALLEST - 0.1)
      report(where, `${what} is ${size.toFixed(0)} px high, the limit is ${SMALLEST}`)
    if (contrast[i] < CONTRAST)
      report(where, `${what} has a contrast of ${contrast[i].toFixed(1)}, it needs ${CONTRAST}`)
    if (t.left < 0 || t.top < 0 || t.right > SIZE.width || t.bottom > SIZE.height)
      report(where, `${what} is cut off at the edge`)
    for (const o of texts.slice(i + 1))
      if (t.left < o.right && o.left < t.right && t.top < o.bottom && o.top < t.bottom)
        report(where, `${what} overlaps "${o.text.slice(0, 40)}"`)
    if (t.id === 'line' && t.rows > 2)
      report(where, `the line runs over ${t.rows} rows, two at most`)
  }
  return brightness
}

function readTexts() {
  const found = []
  for (const el of document.querySelectorAll('#line, #source, #place, .label, #handle')) {
    const box = el.getBoundingClientRect()
    if (!box.width || !el.textContent.trim() || getComputedStyle(el).visibility === 'hidden')
      continue
    const range = document.createRange()
    range.selectNodeContents(el)
    const style = getComputedStyle(el)
    const text = range.getBoundingClientRect()
    const area = el.id === 'line' ? text : box
    found.push({
      id: el.id,
      text: el.textContent.trim(),
      size: parseFloat(style.fontSize),
      color: style.color
        .match(/[\d.]+/g)
        .slice(0, 3)
        .map(Number),
      rows: Math.round(text.height / parseFloat(style.lineHeight)),
      inner: { left: text.left, top: text.top, right: text.right, bottom: text.bottom },
      left: area.left,
      top: area.top,
      right: area.right,
      bottom: area.bottom,
    })
  }
  return found
}

async function readPixels({ png, texts }) {
  const image = new Image()
  image.src = `data:image/png;base64,${png}`
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  const paint = canvas.getContext('2d', { willReadFrequently: true })
  paint.drawImage(image, 0, 0)
  const linear = (v) => (v <= 10 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
  const luminance = (r, g, b) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
  // the scene alone: the light band behind the line would hide that it is dark
  const top = Math.round(canvas.height * 0.34)
  const scene = paint.getImageData(0, top, canvas.width, canvas.height - top).data
  const values = []
  for (let i = 0; i < scene.length; i += 16)
    values.push(0.2126 * scene[i] + 0.7152 * scene[i + 1] + 0.0722 * scene[i + 2])
  values.sort((a, b) => a - b)
  const contrast = texts.map(({ inner, color }) => {
    const x = Math.max(0, Math.floor(inner.left))
    const y = Math.max(0, Math.floor(inner.top))
    const w = Math.max(1, Math.min(canvas.width, Math.ceil(inner.right)) - x)
    const h = Math.max(1, Math.min(canvas.height, Math.ceil(inner.bottom)) - y)
    const data = paint.getImageData(x, y, w, h).data
    const own = luminance(...color)
    const ratios = []
    for (let i = 0; i < data.length; i += 4) {
      const behind = luminance(data[i], data[i + 1], data[i + 2])
      ratios.push((Math.max(own, behind) + 0.05) / (Math.min(own, behind) + 0.05))
    }
    ratios.sort((a, b) => a - b)
    return ratios[Math.floor(ratios.length * 0.02)] // the worst spots, without stray pixels
  })
  return { brightness: values[values.length >> 1], contrast }
}

async function checkHandle(page, b) {
  const stage = async (value) => {
    await show(page, b, undefined, value)
    const cover = await page.addStyleTag({
      content: 'body > :not(#stage) { visibility: hidden !important }',
    })
    const picture = await page.screenshot()
    await cover.evaluate((el) => el.remove())
    return picture
  }
  const low = await stage(0)
  await checkTexts(page, `${b.name} with the handle at its start`, fail)
  const high = await stage(1)
  await checkTexts(page, `${b.name} with the handle at its end`, fail)
  if (low.equals(high)) fail(b.name, 'the handle moves nothing in the scene')

  // take hold of it at one end and pull it with the mouse to where its way ends
  await stage(0)
  const { x, y, width, height } = await page.locator('#handle').boundingBox()
  const target = await page.evaluate(() => window.deck.handleEnd())
  await page.mouse.move(x + width / 2, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(target.x, target.y, { steps: 4 })
  await page.mouse.up()
  const value = Number(await page.locator('#handle').getAttribute('aria-valuenow'))
  if (value < 95)
    fail(b.name, `the handle does not follow the mouse (${value} % after a full pull)`)
  await page.mouse.move(0, 0)
  await show(page, b)
}

// ------------------------------------------------------------------ when something breaks

async function checkBrokenScenes() {
  const slides = beats.filter((b) => b.beat === 0)
  const queue = [...slides]
  const work = async () => {
    for (let b = queue.shift(); b; b = queue.shift()) {
      const { page } = await open(`&break=${b.slide + 1}`)
      const other = slides[(b.slide + 1) % slides.length]
      const [broken, next] = await page.evaluate(
        ([b, other]) =>
          [b, other].map(({ slide }) => {
            window.deck.show(slide, 0)
            return {
              failed: document.body.classList.contains('failed'),
              title: document
                .getElementById('line')
                .textContent.startsWith(window.deck.deck.slides[slide].title),
            }
          }),
        [{ slide: b.slide }, { slide: other.slide }]
      )
      if (!broken.failed || !broken.title)
        fail(`slide ${b.slide + 1}`, 'does not show its title when its scene fails')
      if (other !== b && next.failed)
        fail(`slide ${b.slide + 1}`, 'takes another slide down when its scene fails')
      await page.close()
    }
  }
  await Promise.all([work(), work()])

  // a scene that is built but cannot be compiled must not stop the deck either
  const { page } = await open('&break-compile=1').catch(() => ({}))
  if (!page) return fail('slide 1', 'stops the whole deck when it cannot be compiled')
  await show(page, slides[0])
  const title = await page.evaluate(() => window.deck.deck.slides[0].title)
  if (!(await page.locator('#line').innerText()).startsWith(title))
    fail('slide 1', 'does not show its title when it cannot be compiled')
  if (slides.length > 1) {
    await show(page, slides[1])
    if (await page.evaluate(() => document.body.classList.contains('failed')))
      fail('slide 1', 'takes another slide down when it cannot be compiled')
  }
  await page.close()
}

async function checkWithoutWebGL() {
  const { page } = await open('&nogl')
  for (const b of beats) {
    await show(page, b)
    const text = await page.locator('#line').innerText()
    if (!text.includes(b.line)) fail(b.name, 'shows no text without WebGL')
  }
  await page.close()
}

// ------------------------------------------------------------------ pictures

async function contactSheet(list) {
  const page = await context.newPage()
  await page.setViewportSize({ width: 1500, height: 200 })
  await page.setContent(
    `<body style="margin:0;background:#777;font-size:0">${list
      .map(
        (b) =>
          `<img style="width:496px;margin:2px" src="data:image/png;base64,${b.end.toString('base64')}">`
      )
      .join('')}</body>`
  )
  await page.waitForTimeout(100)
  writeFileSync('check/sheet.png', await page.screenshot({ fullPage: true }))
  await page.close()
}
