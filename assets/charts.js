import {compact, definitions, esc, figure, fmt, icon, info, money} from './ui.js'

export const change = n => (n < 0 ? '−' : n > 0 ? '+' : '') + money(Math.abs(n))
const titles = {history: 'Treasury balance · 1 year', monthly: 'Monthly on-chain disbursements'}

export function chart(key) {
  return `<section class="chart series" data-chart="${key}">
    <div class="toolbar"><h2>${titles[key]} ${info(key)}</h2>
      <button class="png" data-png aria-label="Download ${titles[key]} PNG">${icon('download')} PNG</button>
    </div>
    <div class="reading"></div>
    <div class="plot" tabindex="0" role="slider" aria-label="${titles[key]} · Arrow keys to inspect, Enter to copy" aria-valuemin="1"></div>
  </section>`
}

export function series(t, key) {
  const monthly = key === 'monthly'
  const rows = monthly ? t.intersect.monthlyDisbursed : t.macro.treasuryHistory
  const points = rows.map(p => monthly ? {
    date: p.month, value: p.ada, detail: fmt(p.milestonesWithdrawn) + ' milestones'
  } : {
    date: p.date, value: p.treasuryAda, detail: 'Epoch ' + p.epoch + (p.netChangeAda == null ? '' : ' · ' + change(p.netChangeAda))
  })
  const difference = monthly ? Math.abs(t.intersect.totalDisbursedAda - rows.reduce((s, p) => s + p.ada, 0)) : 0
  const note = monthly ? (difference ? `Monthly amounts and contract totals differ by ${money(difference)} due to rounding.` :
    'Milestone payments from Intersect treasury contracts.') : '1-year change ' + change(t.macro.treasuryChange1yAda)
  return {monthly, points, title: titles[key], note, source: definitions[key][2][0]}
}

// SVG and the high-resolution share card use the same scale, ticks and paths.
export function geometry({monthly, points}, width, height, font) {
  const left = font * 4.5, right = width - font / 2
  const values = points.map(p => p.value)
  const min = monthly ? 0 : Math.min(...values)
  const max = Math.max(...values)
  const raw = (max - min || 1) / 4
  const unit = 10 ** Math.floor(Math.log10(raw))
  const step = unit * [1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10].find(n => unit * n >= raw)
  const low = Math.floor(min / step) * step
  const count = Math.max(1, Math.ceil((max - low) / step))
  const grid = Array.from({length: count + 1}, (_, i) =>
    ({y: height * (1 - i / count), label: compact(low + i * step)}))
  const dx = (right - left) / Math.max(1, monthly ? points.length : points.length - 1)
  const coords = points.map((p, i) => ({
    x: left + dx * (monthly ? i + .5 : i), y: height * (1 - (p.value - low) / (step * count))
  }))
  const ticks = Math.min(9, points.length, Math.max(2, Math.floor((right - left) / (font * 6.8))))
  const dates = Array.from({length: ticks}, (_, n) => {
    const i = Math.round(n * (points.length - 1) / (ticks - 1 || 1))
    const x = Math.max(left, Math.min(coords[i].x - 2.1 * font, right - 4.2 * font))
    return {x, label: points[i].date.slice(0, 7)}
  })
  const path = monthly ? coords.map(({x, y}, i) => {
    const h = values[i] ? Math.max(1, height - y) : 0
    return `M${x - .3 * dx} ${height}v-${h}h${.6 * dx}v${h}Z`
  }).join('') : 'M' + coords.map(p => p.x + ' ' + p.y).join('L')
  return {left, right, grid, dates, dx, coords, path}
}

let observer
export function bindCharts(root, treasury) {
  observer?.disconnect()
  const el = root.querySelector('[data-chart]')
  if (!el) return
  const key = el.dataset.chart, data = series(treasury, key)
  const {points, monthly, title} = data
  const plot = el.querySelector('.plot'), reading = el.querySelector('.reading')
  if (!points.length) {
    plot.replaceWith('No history available.')
    el.querySelector('[data-png]').remove()
    return
  }
  if (monthly) el.insertAdjacentHTML('beforeend', `<p class="hint">${esc(data.note)}</p>`)
  plot.setAttribute('aria-valuemax', points.length)
  let selected = points.length - 1, graph
  function select(index) {
    selected = Math.min(points.length - 1, Math.max(0, index))
    el.dataset.selected = selected
    const p = points[selected], {x, y} = graph.coords[selected]
    const caption = p.date + ' · ' + p.detail
    reading.innerHTML = figure(title + ' · ' + caption, money(p.value), key) + `<span>${esc(caption)}</span>`
    plot.setAttribute('aria-valuenow', selected + 1)
    plot.setAttribute('aria-valuetext', caption + ' · ' + money(p.value))
    plot.querySelector('.guide').setAttribute('transform', `translate(${x},0)`)
    plot.querySelector('circle').setAttribute('cy', y)
  }
  function render() {
    const w = plot.clientWidth, h = plot.clientHeight - 40
    graph = geometry(data, w, h, 12)
    const {left, right, grid, dates, path, dx} = graph
    plot.innerHTML = `<svg width="100%" height="100%" aria-hidden="true"><g transform="translate(0,10)">
      ${grid.map(({label, y}) => `<text y="${y + 4}">${label}</text><path class="gridline" d="M${left} ${y}H${right}"/>`).join('')}
      ${dates.map(({label, x}) => `<text x="${x}" y="${h + 23}">${esc(label)}</text>`).join('')}
      <g class="guide">
        ${monthly ? `<rect x="${-dx / 2}" width="${dx}" height="${h}" fill="var(--hover)"/>` : ''}
        <path d="M0 0V${h}" stroke="var(--axis)" stroke-dasharray="3 3"/>
        <circle r="4" fill="var(--blue)" stroke="var(--bg)" stroke-width="2"/>
      </g>
      <path d="${path}" fill="${monthly ? 'var(--blue)' : 'none'}" stroke="${monthly ? 'none' : 'var(--blue)'}" stroke-width="2.2" stroke-linejoin="round"/>
    </g></svg>`
    select(selected)
  }
  function point(event) {
    const x = event.clientX - plot.getBoundingClientRect().left
    const i = Math.round((x - graph.coords[0].x) / graph.dx)
    if (i !== selected) select(i)
  }
  plot.addEventListener('pointermove', point)
  plot.addEventListener('pointerdown', point)
  plot.addEventListener('click', () => reading.querySelector('button').click())
  plot.addEventListener('keydown', event => {
    const moves = {ArrowLeft: selected - 1, ArrowRight: selected + 1, ArrowDown: selected - 1,
      ArrowUp: selected + 1, Home: 0, End: points.length - 1}
    if (Object.hasOwn(moves, event.key)) select(moves[event.key])
    else if (event.key === 'Enter' || event.key === ' ') reading.querySelector('button').click()
    else return
    event.preventDefault()
  })
  observer = new ResizeObserver(render)
  observer.observe(plot)
  render()
}
