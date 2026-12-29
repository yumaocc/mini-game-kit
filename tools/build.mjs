import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const entries = {
  core: 'core/index',
  content: 'content/index',
  scenes: 'scenes/index',
  common: 'common/index',
  render: 'render/index',
  canvas: 'render/canvas',
  iso: 'render/iso',
  pixi: 'render/pixi',
  three: 'render/three',
  ortho: 'render/ortho',
  'three-assets': 'render/three-assets',
  assets: 'h5/assets',
  input: 'h5/input',
  audio: 'h5/audio',
  ui: 'h5/ui',
  // Keep existing 0.1 import paths working in the SDK. New projects never copy these entries.
  systems: 'systems/index',
  kinema: 'adapters/kinema',
  overworld: 'adapters/overworld',
  h5: 'h5/index',
}
const notices = {
  '@overworld-engine/core': 'Overworld',
  '@overworld-engine/quest': 'Overworld',
  '@pixi/colord': 'pixi-colord',
  '@xmldom/xmldom': 'xmldom',
}

export function noticeFor(names) {
  return [...new Set(names)]
    .sort()
    .map((name) => {
      if (!/^[a-z0-9.-]+$/i.test(name)) throw new Error('Invalid notice name')
      return name + '\n' + fs.readFileSync(path.join(root, 'licenses', name + '.txt'), 'utf8')
    })
    .join('\n')
}

// Follow the real esbuild dependency graph, including async chunks needed after startup.
// Never infer shared dependencies from hashed filenames or copy every file in dist.
function describe(outputs, id) {
  const files = new Set(),
    libraries = new Set(),
    sources = new Set()
  let bytes = 0
  function visit(key) {
    const name = key.slice('dist/'.length)
    if (files.has(name)) return
    const output = outputs[key]
    if (!output || !key.startsWith('dist/')) throw new Error('Unknown build output: ' + key)
    files.add(name)
    bytes += output.bytes
    for (const input of Object.keys(output.inputs)) {
      const pkg = input.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1]
      if (pkg) libraries.add(pkg)
      sources.add(input)
    }
    for (const dep of output.imports) {
      if (dep.external) throw new Error('External runtime dependency: ' + dep.path)
      visit(dep.path)
    }
  }
  visit('dist/' + id + '.js')
  if (!['h5', 'three', 'ortho', 'three-assets'].includes(id) && libraries.has('three'))
    throw new Error('Three.js leaked into ' + id)
  if (id !== 'pixi' && libraries.has('pixi.js')) throw new Error('PixiJS leaked into ' + id)
  if (!['h5', 'three-assets'].includes(id) && [...sources].some((s) => s.endsWith('/GLTFLoader.js')))
    throw new Error('GLB loader leaked into ' + id)
  if (
    !['systems', 'overworld', 'kinema'].includes(id) &&
    [...sources].some((s) => /^src\/(systems|adapters|engine)\//.test(s))
  )
    throw new Error('Unexpected extension in ' + id)
  const licenses = [...libraries].map((pkg) => notices[pkg] ?? pkg)
  if (id === 'kinema') licenses.push('Kinema-MIT')
  return {
    files: [...files],
    bytes,
    libraries: [...libraries].sort(),
    notices: [...new Set(licenses)].sort(),
  }
}

export async function buildKit() {
  const { build } = await import('esbuild')
  const { outputFiles, metafile } = await build({
    absWorkingDir: root,
    entryPoints: Object.fromEntries(
      Object.entries(entries).map(([id, src]) => [id, 'src/' + src + '.js']),
    ),
    bundle: true,
    splitting: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2021',
    define: { 'process.env.NODE_ENV': '"production"' },
    minify: true,
    legalComments: 'eof',
    write: false,
    metafile: true,
    outdir: 'dist',
    chunkNames: 'shared/[hash]',
  })
  const graph = Object.fromEntries(
    Object.keys(entries).map((id) => [id, describe(metafile.outputs, id)]),
  )
  const folder = path.join(root, 'dist')
  const notices = noticeFor(Object.values(graph).flatMap((r) => r.notices))
  const files = outputFiles.map((file) => path.relative(folder, file.path).split(path.sep).join('/'))
  const manifest = path.join(folder, 'files.json')
  const old = fs.existsSync(manifest) ? JSON.parse(fs.readFileSync(manifest, 'utf8')) : []
  for (const file of outputFiles) {
    fs.mkdirSync(path.dirname(file.path), { recursive: true })
    fs.writeFileSync(file.path, file.contents)
  }
  fs.copyFileSync(path.join(root, 'src/content/pack.schema.json'), path.join(folder, 'pack.schema.json'))
  fs.writeFileSync(path.join(folder, 'NOTICE.txt'), notices)
  fs.writeFileSync(path.join(folder, 'graph.json'), JSON.stringify(graph, null, 2) + '\n')
  files.push('pack.schema.json', 'NOTICE.txt', 'graph.json')
  fs.writeFileSync(manifest, JSON.stringify(files, null, 2) + '\n')
  for (const f of old)
    if (/^shared\/[A-Z0-9]+\.js$/.test(f) && !files.includes(f))
      fs.rmSync(path.join(folder, f), { force: true })
  console.log(
    'ES modules built · core ' + graph.core.bytes + ' bytes · ' + Object.keys(graph).length + ' entries',
  )
  return graph
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await buildKit()
