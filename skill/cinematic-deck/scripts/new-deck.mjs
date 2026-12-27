// Starts a deck: copies the template, installs its packages and runs the check on the examples.
//   node <skill>/scripts/new-deck.mjs deck-src
import { cpSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const target = resolve(process.argv[2] ?? 'deck-src')
const template = resolve(dirname(fileURLToPath(import.meta.url)), '../assets/template')
try {
  mkdirSync(dirname(target), { recursive: true })
  mkdirSync(target) // fails if it exists, so two calls never write into the same folder
} catch (error) {
  console.error(
    error.code === 'EEXIST' ? `${target} already exists. Choose another folder.` : error.message
  )
  process.exit(1)
}
cpSync(template, target, { recursive: true })
console.log(`Copied the template to ${target}`)

for (const [what, args] of [
  ['Installing three.js, esbuild and the fonts', ['install', '--no-fund', '--no-audit']],
  ['Building and checking the example slides', ['run', '-s', 'check']],
]) {
  console.log(`${what} …`)
  const { status } = spawnSync('npm', args, {
    cwd: target,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
  if (status !== 0) {
    console.error(`"npm ${args.join(' ')}" failed in ${target}.`)
    process.exit(status ?? 1)
  }
}
console.log(`
The machine can build decks. Now, in this order:
1. storyboard.md: replace the rows with yours, one per beat, and show them to the user.
2. src/slides/: delete the examples, write slide 1 only, list it in src/deck.js.
3. npm run check, then open check/sheet.png. Go on to slide 2 when slide 1 is right.`)
