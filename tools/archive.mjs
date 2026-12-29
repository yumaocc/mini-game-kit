import fs from 'node:fs'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { zipSync } from 'fflate'
import { buildKit } from './build.mjs'
import { scaffold, engines } from './create.mjs'
const root = fileURLToPath(new URL('..', import.meta.url))
const output = path.resolve(process.argv[2] ?? path.join(root, 'releases'))
const temp = fs.mkdtempSync(path.join(tmpdir(), 'mini-game-kit-'))
const source = [
  'README.md',
  'SKILL.md',
  'agents',
  'scripts',
  'package.json',
  'package-lock.json',
  'src',
  'template',
  'tests',
  'docs',
  'licenses',
  'tools',
  'dist',
]
function archive(name, dir, inputs) {
  const files = Object.create(null)
  function add(file) {
    const full = path.join(dir, file),
      stat = fs.lstatSync(full)
    if (stat.isSymbolicLink()) throw new Error('Unexpected link: ' + file)
    if (stat.isDirectory()) {
      for (const child of fs.readdirSync(full).sort()) {
        if (child.startsWith('.') || child === 'node_modules') continue
        add(file + '/' + child)
      }
    } else if (stat.isFile()) files[name + '/' + file] = new Uint8Array(fs.readFileSync(full))
  }
  for (const file of inputs) add(file)
  const target = path.join(output, name + '.zip')
  fs.writeFileSync(target, zipSync(files, { level: 8 }))
  console.log(target)
}
try {
  await buildKit()
  fs.mkdirSync(output, { recursive: true })
  const presets = {
    starter: 'none',
    ...Object.fromEntries(Object.keys(engines).map((mode) => [mode, mode])),
    mixed: 'all',
  }
  for (const [name, mode] of Object.entries(presets)) {
    const starter = scaffold(path.join(temp, name), 'my-project', {
      mode,
      with: mode === 'all' ? 'all' : 'none',
    })
    execFileSync(process.execPath, ['check.mjs'], { cwd: starter, stdio: 'inherit' })
    archive('mini-game-' + name, starter, fs.readdirSync(starter))
  }
  archive('mini-game-kit', root, source)
  execFileSync(
    'npm',
    [
      'pack',
      '--ignore-scripts',
      '--cache',
      path.join(temp, 'cache'),
      '--loglevel=error',
      '--pack-destination',
      output,
    ],
    {
      cwd: root,
      stdio: 'inherit',
    },
  )
} finally {
  fs.rmSync(temp, { recursive: true, force: true })
}
