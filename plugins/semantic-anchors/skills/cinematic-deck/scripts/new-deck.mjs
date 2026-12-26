// Starts a deck: copies the template, installs its packages and runs the check on the examples.
//   node <skill>/scripts/new-deck.mjs deck-src
import { cpSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const target = resolve(process.argv[2] ?? 'deck-src')
const template = resolve(dirname(fileURLToPath(import.meta.url)), '../assets/template')
if (existsSync(target)) {
  console.error(`${target} already exists. Choose another folder.`)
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
console.log('Ready. Replace the slides in src/slides/ and list yours in src/deck.js.')
