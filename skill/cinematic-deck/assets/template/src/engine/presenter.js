// Everything the speaker uses on stage: keys, notes, overview, frame rate.
const $ = (id) => document.getElementById(id)
const HELP = `Right, Space   next beat
Left           previous beat, played backward
Shift + arrow  scrub by hand
Up, Down       move the handle
1 - 9          go to a slide
O              overview
N              notes in a second window
F              full screen
B              black screen
P              frame rate
?              this help`

export function createPresenter(deck) {
  const { line } = deck
  const benching = new URLSearchParams(location.search).has('bench')
  let notes = null
  let started = null
  let panel = null // what the panel shows: 'help', 'rate', 'blocked' or 'result'

  const jump = (slide, beat) => {
    line.play(slide, beat)
    $('overview').hidden = true
    after()
  }

  function onKey(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
    started ??= Date.now()
    if (event.shiftKey && key === 'ArrowRight') line.scrub(0.06)
    else if (event.shiftKey && key === 'ArrowLeft') line.scrub(-0.06)
    else if (['ArrowRight', 'PageDown', ' '].includes(key)) event.repeat || line.next()
    else if (['ArrowLeft', 'PageUp', 'Backspace'].includes(key)) event.repeat || line.prev()
    else if (key === 'ArrowUp') deck.nudge(0.05)
    else if (key === 'ArrowDown') deck.nudge(-0.05)
    else if (key === 'Home') jump(0, 0)
    else if (key === 'End') jump(...deck.beats[deck.beats.length - 1])
    else if (/^[1-9]$/.test(key) && deck.deck.slides[key - 1]) jump(key - 1, 0)
    else if (key === 'o') overview()
    else if (key === 'n') openNotes()
    else if (key === 'b' || key === '.') document.body.classList.toggle('black')
    else if (key === 'f')
      document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen()
    else if (key === 'p') show('rate')
    else if (key === '?') show('help')
    else if (key === 'Escape') {
      $('overview').hidden = true
      show(null)
    } else return
    event.preventDefault()
    after()
  }
  addEventListener('keydown', onKey)

  // the pointer disappears when nobody uses it
  let resting
  const wake = () => {
    document.body.classList.remove('idle')
    clearTimeout(resting)
    resting = setTimeout(() => document.body.classList.add('idle'), 2500)
  }
  addEventListener('pointermove', wake)
  wake()

  function show(what) {
    panel = panel === what ? null : what
    $('panel').hidden = !panel
    if (panel === 'help') $('panel').textContent = HELP
    if (panel === 'rate') $('panel').textContent = 'measuring …'
    if (panel === 'blocked')
      $('panel').textContent =
        'The browser blocked the notes window. Allow pop-ups and press N again.'
  }

  function current() {
    const at = deck.beats.findIndex(([s, b]) => s === line.slide && b === line.beat)
    const beat = (i) => deck.beats[i] && deck.deck.slides[deck.beats[i][0]].beats[deck.beats[i][1]]
    return { now: beat(at), next: beat(at + 1), at }
  }

  function noteText() {
    const { now, next, at } = current()
    const seconds = started ? Math.floor((Date.now() - started) / 1000) : 0
    const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
    return [
      `${clock}    beat ${at + 1} of ${deck.beats.length}`,
      now.line,
      now.notes ?? '',
      next ? `Next: ${next.line}` : 'Last beat.',
    ].join('\n\n')
  }

  function openNotes() {
    notes = open('', 'deck-notes', 'width=900,height=640')
    if (!notes) return show('blocked') // never show the notes here: the audience sees this screen
    notes.document.title = 'Notes'
    notes.document.body.style.cssText =
      'margin:32px;font:26px/1.45 Georgia,serif;white-space:pre-wrap;color:#f7f5f0;background:#0b1118'
    notes.addEventListener('keydown', onKey)
    after()
  }

  function after() {
    deck.redraw()
    if (notes?.closed) notes = null
    if (notes) notes.document.body.textContent = noteText()
  }
  setInterval(() => notes && after(), 1000)

  function overview() {
    const box = $('overview')
    if (!box.hidden) return (box.hidden = true)
    const back = [line.slide, line.beat]
    const restore = deck.remember()
    box.textContent = ''
    for (const [slide, beat] of deck.beats) {
      deck.show(slide, beat)
      const button = document.createElement('button')
      const picture = document.createElement('canvas')
      picture.width = 480
      picture.height = 270
      if (deck.view) picture.getContext('2d').drawImage($('stage'), 0, 0, 480, 270)
      button.append(picture, deck.deck.slides[slide].beats[beat].line)
      button.className = slide === back[0] && beat === back[1] ? 'here' : ''
      button.addEventListener('click', () => jump(slide, beat))
      box.append(button)
    }
    restore()
    box.hidden = false
  }

  // ---------------------------------------------------------------- frame rate

  let window60 = []
  let all = []
  let done = false
  if (benching) {
    line.play(0, 0)
    show('rate')
  }

  const summary = (times) => {
    const sorted = [...times].sort((a, b) => a - b)
    const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]
    const late = times.filter((ms) => ms > 20).length / times.length
    // 5 % tolerance on the median, because browsers round the times of frames
    return { median: at(0.5), slow: at(0.99), late, holds: at(0.5) <= 17.5 && late < 0.01 }
  }

  return {
    /** Called after every frame with its length; `busy` if a picture was drawn. */
    tick(ms, busy) {
      if (busy && ms > 0) {
        window60.push(ms)
        if (benching && !done) all.push(ms)
      }
      if (benching && !done && line.resting) {
        const { at } = current()
        if (deck.beats[at + 1]) line.next()
        else {
          done = true
          const { median, slow, late, holds } = summary(all.slice(5))
          const info = deck.view?.info() ?? {}
          $('panel').hidden = false
          $('panel').textContent = [
            holds ? 'The deck holds 60 fps.' : 'The deck does not hold 60 fps.',
            `median ${median.toFixed(1)} ms, slowest 1 % from ${slow.toFixed(1)} ms`,
            `${(late * 100).toFixed(1)} % of ${all.length} frames took longer than 20 ms`,
            `${info.size}, ${info.gpu}`,
          ].join('\n')
          panel = 'result'
        }
      }
      if (panel === 'rate' && window60.length >= 30) {
        const { median, slow } = summary(window60)
        const info = deck.view?.info() ?? {}
        $('panel').textContent =
          `${Math.round(1000 / median)} fps, slowest ${slow.toFixed(1)} ms\n${info.size}, quality level ${info.level}`
        window60 = []
      }
      if (window60.length > 60) window60 = []
    },
  }
}
