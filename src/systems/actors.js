import { identifier, record, records } from './records.js'

function actor({ id, team = null, stats = {}, hp, maxHp = hp ?? 1 }) {
  if (hp === undefined) hp = maxHp
  if (!Number.isFinite(maxHp) || maxHp <= 0 || !Number.isFinite(hp) || hp < 0 || hp > maxHp) {
    throw new RangeError('Expected 0 <= hp <= maxHp with positive maxHp')
  }
  if (team !== null) identifier(team)
  for (const [name, value] of Object.entries(record(stats))) {
    if (!name.trim() || !Number.isFinite(value)) throw new TypeError('Invalid stat: ' + name)
  }
  return { id: identifier(id), team, hp, maxHp, stats: Object.freeze({ ...stats }) }
}

export function actors({ initial = [] } = {}) {
  return { id: 'actors', setup: () => records(initial, actor) }
}
