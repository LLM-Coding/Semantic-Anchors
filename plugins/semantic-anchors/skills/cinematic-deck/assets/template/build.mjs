// Bundles src/ into one self-contained deck.html: code, styles and fonts inline.
import { readFileSync, writeFileSync } from 'node:fs'
import { build } from 'esbuild'

const result = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2022',
  loader: { '.woff2': 'dataurl' },
  outdir: 'out',
  write: false,
})
const file = (ending) => result.outputFiles.find((f) => f.path.endsWith(ending)).text
const html = readFileSync('src/shell.html', 'utf8')
  .replace('/*CSS*/', () => file('.css'))
  .replace('/*JS*/', () => file('.js').replace(/<\/script/gi, '<\\/script'))
writeFileSync('deck.html', html)
console.log(`deck.html ${Math.round(html.length / 1024)} KB`)
