import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { buildKit, noticeFor } from './build.mjs'
const root = fileURLToPath(new URL('..', import.meta.url))

export const engines = Object.freeze({
  '2d': 'canvas',
  '2.5d': 'iso',
  '3d': 'three',
  '2d-pixi': 'pixi',
  '2.5d-ortho': 'ortho',
})
export const options = ['assets', 'input', 'audio', 'common', 'ui', 'scenes', 'three-assets']
function select(value, available) {
  if (value === 'none') return []
  if (value === 'all') return [...available]
  const ids = [...new Set(value.split(',').map((v) => v.trim()))]
  for (const id of ids)
    if (!available.includes(id))
      throw new Error('不支持的选项 ' + id + '，可选择 ' + available.join(', '))
  return ids
}

export function scaffold(
  target,
  projectId,
  { mode = 'none', with: extras = 'none', orientation = 'auto' } = {},
) {
  const dest = path.resolve(target)
  if (typeof projectId !== 'string' || !/^[a-z][a-z0-9-]{0,47}$/.test(projectId))
    throw new Error('请使用小写字母开头、最长 48 字符的项目 ID，允许数字和连字符')
  if (fs.existsSync(dest)) throw new Error('目录已经存在，未覆盖文件：' + dest)
  if (!['auto', 'portrait', 'landscape'].includes(orientation))
    throw new Error('屏幕方向应为 auto、portrait 或 landscape')
  const modes = select(mode, Object.keys(engines))
  const renderers = modes.map((m) => engines[m])
  const allowThree = renderers.some((id) => id === 'three' || id === 'ortho')
  const modules = select(
    extras,
    options.filter((option) => allowThree || option !== 'three-assets'),
  )
  const entries = ['core', 'content', ...(modes.length ? ['render'] : []), ...renderers, ...modules]
  const graph = JSON.parse(fs.readFileSync(path.join(root, 'dist/graph.json'), 'utf8'))
  const files = new Set(entries.flatMap((id) => graph[id].files))
  files.add('pack.schema.json')
  const notices = noticeFor(entries.flatMap((id) => graph[id].notices))
  for (const file of files) {
    if (!/^(?:shared\/[A-Z0-9]+\.js|[a-z0-9-]+\.js|pack\.schema\.json)$/.test(file))
      throw new Error('Invalid module path: ' + file)
  }
  // Only write into a newly created directory. Never touch existing projects.
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.mkdirSync(dest)
  try {
    const copy = (file, name = file) => {
      fs.mkdirSync(path.dirname(path.join(dest, name)), { recursive: true })
      fs.copyFileSync(path.join(root, file), path.join(dest, name))
    }
    for (const file of ['app.js', 'package.json', 'check.mjs', 'README.md'])
      copy('template/' + file, file)
    const docs = ['runtime', 'content', 'rendering', 'h5', 'common', 'three', 'canvas', 'input']
    for (const doc of docs) copy('docs/' + doc + '.md')
    for (const file of files) copy('dist/' + file, 'kit/' + file)
    fs.writeFileSync(path.join(dest, 'kit/NOTICE.txt'), notices)
    const json = (name, data) =>
      fs.writeFileSync(path.join(dest, name), JSON.stringify(data, null, 2) + '\n')
    json('content.json', {
      schemaVersion: 1,
      id: projectId,
      version: 1,
      assets: [],
      scenes: [],
      data: {},
    })
    json('kit/project.json', { modes, modules, orientation, files: [...files].sort() })
    if (modes.length) {
      for (const file of ['index.html', 'mount.js', 'main.js', 'serve.mjs'])
        copy('template/' + file, file)
      const pkg = JSON.parse(fs.readFileSync(path.join(dest, 'package.json'), 'utf8'))
      pkg.scripts.start = 'node serve.mjs'
      json('package.json', pkg)
      // Static specifiers are important for clients rebuilding the starter with their own bundler.
      const rows = modes.map((m) => "  '" + m + "': () => import('./kit/" + engines[m] + ".js'),")
      fs.writeFileSync(
        path.join(dest, 'modes.js'),
        "export const orientation = '" +
          orientation +
          "'\nexport const loaders = {\n" +
          rows.join('\n') +
          '\n}\n',
      )
    }
    return dest
  } catch (error) {
    fs.rmSync(dest, { recursive: true, force: true })
    throw error
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      mode: { type: 'string' },
      with: { type: 'string' },
      orientation: { type: 'string' },
      prebuilt: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  })
  const [target, id = path.basename(target ?? '')] = positionals
  if (values.help || !target || positionals.length > 2) {
    console.log(
      'npm run new -- 目录 [项目id] [--mode 2d,2.5d,3d,2d-pixi,2.5d-ortho] [--prebuilt] [--with assets,input,audio,common,ui,scenes,three-assets] [--orientation auto|portrait|landscape]',
    )
    if (!values.help) process.exitCode = 1
  } else {
    if (!values.prebuilt) await buildKit()
    console.log('空项目已创建：' + scaffold(target, id, values))
  }
}
