// All project paths are relative to the caller. Framework files resolve relative to this script.
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { execFileSync } from 'node:child_process'
import { scaffold, engines, options } from '../tools/create.mjs'

const { version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url)))
const graph = JSON.parse(fs.readFileSync(new URL('../dist/graph.json', import.meta.url)))
function describe(directory) {
  const root = path.resolve(directory)
  const kit = path.join(root, 'kit')
  const { modes, modules, orientation, files } = JSON.parse(
    fs.readFileSync(path.join(kit, 'project.json')),
  )
  if (![modes, modules, files].every(Array.isArray)) throw new Error('无法识别项目清单')
  const missing = []
  for (const file of files) {
    if (
      typeof file !== 'string' ||
      !/^(?:shared\/[A-Za-z0-9_-]+\.js|[a-z0-9-]+\.js|pack\.schema\.json)$/.test(file)
    )
      throw new Error('清单中有无效模块路径')
    if (!fs.statSync(path.join(kit, file), { throwIfNoEntry: false })?.isFile()) missing.push(file)
  }
  const entries = ['core', 'content', ...modules]
  if (modes.length) entries.push('render', ...modes.map((mode) => engines[mode]))
  const known =
    modes.every((id) => Object.hasOwn(engines, id)) && modules.every((id) => options.includes(id))
  const expected = known ? new Set(entries.flatMap((id) => graph[id].files)) : null
  const actual = files.filter((file) => file.endsWith('.js'))
  return {
    directory: root,
    skillKitVersion: version,
    modes,
    modules,
    orientation,
    missing,
    sameModuleListAsBundledKit:
      expected !== null && expected.size === actual.length && actual.every((file) => expected.has(file)),
    entry: modes.length ? 'main.js' : 'app.js',
  }
}

function run() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      mode: { type: 'string' },
      with: { type: 'string' },
      orientation: { type: 'string' },
      help: { type: 'boolean' },
    },
  })
  const [command, target, id] = positionals
  if (values.help || !command) {
    console.log('Mini Game Kit ' + version)
    console.log(
      'node kit.mjs create DIR [ID] [--mode MODE] [--with MODULES] [--orientation auto|portrait|landscape]',
    )
    console.log('node kit.mjs inspect DIR')
    console.log('Modes (default 2d): ' + Object.keys(engines).join(', ') + ', none')
    console.log('Optional: ' + options.join(', '))
    return
  }
  if (!target || positionals.length > 3) throw new Error('请指定目标目录。用 --help 查看参数')
  if (command === 'inspect') {
    if (id !== undefined || Object.keys(values).length) throw new Error('inspect 仅接收一个项目目录')
    const info = describe(target)
    if (info.missing.length) process.exitCode = 1
    console.log(JSON.stringify(info, null, 2))
    return
  }
  if (command !== 'create') throw new Error('可用命令为 create 和 inspect')
  const dest = path.resolve(target)
  const skillRoot = fs.realpathSync(new URL('../', import.meta.url))
  let parent = path.dirname(dest)
  while (!fs.existsSync(parent)) parent = path.dirname(parent)
  const relative = path.relative(skillRoot, fs.realpathSync(parent))
  if (
    relative === '' ||
    (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))
  ) {
    throw new Error('请把新工程放到技能目录之外的用户工作区')
  }
  scaffold(dest, id ?? path.basename(dest), { mode: '2d', ...values })
  execFileSync(process.execPath, ['check.mjs'], { cwd: dest, stdio: 'inherit' })
  console.log(JSON.stringify(describe(dest), null, 2))
}
try {
  run()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
