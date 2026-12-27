---
name: cinematic-deck
description: >-
  Build a talk as a film the speaker steps through: one offline HTML file in
  which every slide is a live 3D scene and every step is a beat with its own
  line. Use when asked for a cinematic deck, a 3D presentation in the browser,
  or an animated keynote. Brings a ready engine (three.js, bundled with
  esbuild), a kit for scenes, presenter controls, and a check script that
  measures text size, contrast, light, backward play and failing scenes. The
  "Cinematic Deck" contract says what a deck has to be; this skill is the
  how-to and the code.
metadata:
  author: LLM-Coding
  version: "0.1"
  source: https://github.com/LLM-Coding/Semantic-Anchors
license: MIT
---

# Cinematic Deck

Do not write an engine. Copy the one in `assets/template/` and spend the time on the scenes.

| File | What it is |
|---|---|
| `storyboard.md` | one row per beat. **You write this first.** |
| `src/deck.js` | title, accent colour, list of slides. **You edit this.** |
| `src/slides/*.js` | one file per slide. **You write these.** The two that are there are examples: replace them. |
| `src/engine/` | timeline, camera, light, scene kit, presenter keys. Leave it alone. |
| `build.mjs` | bundles everything into `deck.html`, one file, no network requests |
| `check.mjs` | plays the deck in a headless browser, measures it, saves a picture of every beat to `check/` |

It needs Node with access to npm, and Chrome, Edge or Chromium for the check. If one of them is missing, say so before you start.

## Step 1: Facts

Check every fact and figure against a source. Note the source; it goes on the slide. Keep a list of what you corrected.

## Step 2: Start the deck

```bash
node <this skill>/scripts/new-deck.mjs deck-src
```

This copies the template, installs its packages, and builds and checks the two example slides. When that passes, the machine can do everything the deck needs.

## Step 3: Storyboard

Write `deck-src/storyboard.md` before any scene, and show it to the user. Do it also when nobody is there to approve it: it is where you notice that a scene proves nothing. One row per beat; the check reports a beat without one.

- One slide is one place with its own mood of light. Two to four beats belong to it.
- The line says what the fact means, not only what it is. "A ton cost six dollars by hand and sixteen cents in a box" beats "Loading costs fell".
- Cover the line and look at the scene in your mind. If nobody could guess what it is about, find another scene.
- Everything else that the speaker says goes into `notes`.

## Step 4: Walking skeleton

Read [references/scenes.md](references/scenes.md) and one example slide. They are all you need to write scenes; do not read the engine or `check.mjs`. Delete the examples, write slide 1 and nothing else, and run `npm run check` in `deck-src`. Open `check/sheet.png`. What is wrong on slide 1 would be wrong on every slide, so go on only when it is right.

If the handle belongs to a later slide, the check reports `has no handle` until that slide exists; this is the one failure you may leave for now.

## Step 5: One slide at a time

Write the next slide, add it to `src/deck.js`, run `npm run check`, look at the pictures, repair, go on.

## Step 6: Definition of done, per slide

1. `npm run check` reports no failure. Every warning is repaired or has a reason you can name.
2. You opened the picture of every beat in `check/` and answered for each one:
   - Does the scene prove the line, or is it decoration?
   - Is the subject big, whole and in front? Is anything important behind a label?
   - Is there something around it that gives scale: a person, a neighbour, the ground with a shadow?
   - Does it differ from the picture before by more than a label?
3. The slide has notes for every beat.

The check cannot judge the first three questions. They are the ones that decide whether the deck is good.

## Step 7: Hand over

Copy `deck.html` to where the user wants it and keep `deck-src/` next to it, without `node_modules/`. Tell the user:

- which facts you corrected, with the source
- that the file works offline: the page blocks every script, font, image and connection from outside, and the check saw no request
- the keys: right and left for beats, `N` for notes in a second window, `O` for the overview, `F` for full screen, `?` for the rest
- that 60 fps has not been measured on their machine, unless it has. `deck.html?bench` plays the whole deck once and shows the result. The engine lowers its quality by itself when frames take too long.
