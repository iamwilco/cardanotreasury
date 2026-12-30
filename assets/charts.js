import {t} from './i18n.mjs'
import {compact, sources, esc, figure, fmt, icon, info, money} from './ui.js'

export const change = n => (n < 0 ? '−' : n > 0 ? '+' : '') + money(Math.abs(n))

function controls(range, unit) {
  const segment = (name, selected, options) => `<div role="group" aria-label="${t('chart.' + name)}">
    ${Object.entries(options).map(([key, label]) =>
      `<button data-${name}="${key}" aria-pressed="${key === selected}">${label}</button>`).join('')}</div>`
  return `<div class="chart-options">
    ${segment('range', range, {'1y': t('chart.year'), all: t('chart.all')})}
    ${segment('unit', unit, {ADA: 'ADA', USD: 'USD'})}
  </div>`
}

export function chart(key, {range = '1y', unit = 'ADA'} = {}) {
  const title = t('chart.' + key)
  const history = key === 'history'
  return `<section class="chart series" data-chart="${key}" data-range="${range}" data-unit="${unit}">
    <div class="toolbar"><h2>${title} ${info(key)}</h2>
      ${history ? controls(range, unit) : ''}
      <button class="png" data-png aria-label="${t('action.downloadChartPng', {title})}">${icon('download')} PNG</button>
    </div>
    ${history ? '<div class="peak muted"></div>' : ''}
    <div class="reading"></div>
    <div class="plot" tabindex="0" role="slider" aria-label="${t('chart.ariaSlider', {title})}" aria-valuemin="1"></div>
  </section>`
}

export function series({macro, intersect}, key, {range = '1y', unit = 'ADA'} = {}) {
  const source = sources[key][0], title = t('chart.' + key)
  if (key === 'monthly') {
    const points = intersect.monthlyDisbursed.map(p => ({
      date: p.month, value: p.ada, detail: t('chart.milestones', {count: fmt(p.milestonesWithdrawn)})
    }))
    const difference = Math.abs(intersect.totalDisbursedAda - points.reduce((s, p) => s + p.value, 0))
    const note = difference ? t('chart.roundingDiff', {amount: money(difference)}) : t('chart.monthlyNote')
    return {monthly: true, points, title, note, source, unit: 'ADA'}
  }
  const usd = unit === 'USD', all = range === 'all'
  const rows = all ? macro.treasuryHistoryAll : macro.treasuryHistory
  const points = rows.map(p => {
    const detail = usd ? (p.adaPriceUsd == null ? '' : '$' + fmt(p.adaPriceUsd, 4) + '/ADA') :
      (p.netChangeAda == null ? '' : change(p.netChangeAda))
    return {date: p.date, value: usd ? p.treasuryUsd : p.treasuryAda,
      detail: t('site.epochLabel', {epoch: p.epoch}) + (detail ? ' · ' + detail : '')}
  })
  const peak = usd ? macro.treasuryPeakUsd : macro.treasuryPeakAda
  const peakLabel = peak ? t('chart.peak') + ' · ' + peak.date + ' · ' + t('site.epochLabel', {epoch: peak.epoch}) : ''
  const peakValue = peak ? money(usd ? peak.usd : peak.ada, unit) : ''
  const note = !all && !usd ? t('chart.change1y', {amount: change(macro.treasuryChange1yAda)}) :
    peak ? peakLabel + ' · ' + peakValue : ''
  return {monthly: false, points, unit, peak, peakLabel, peakValue, note, source,
    title: title + ' · ' + t(all ? 'chart.all' : 'chart.year') + ' · ' + unit}
}

// SVG and the high-resolution share card use the same scale, ticks and paths.
export function geometry({monthly, points, unit: currency}, width, height, font) {
  const left = font * 4.5, right = width - font / 2
  const values = points.map(p => p.value).filter(Number.isFinite)
  const min = monthly || !values.length ? 0 : Math.min(...values)
  const max = values.length ? Math.max(...values) : 0
  const raw = (max - min || 1) / 4
  const unit = 10 ** Math.floor(Math.log10(raw))
  const step = unit * [1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10].find(n => unit * n >= raw)
  const low = Math.floor(min / step) * step
  const count = Math.max(1, Math.ceil((max - low) / step))
  const grid = Array.from({length: count + 1}, (_, i) =>
    ({y: height * (1 - i / count), label: compact(low + i * step, currency)}))
  const dx = (right - left) / Math.max(1, monthly ? points.length : points.length - 1)
  const coords = points.map((p, i) => ({
    x: left + dx * (monthly ? i + .5 : i), y: p.value == null ? null : height * (1 - (p.value - low) / (step * count))
  }))
  const ticks = Math.min(9, points.length, Math.max(2, Math.floor((right - left) / (font * 6.8))))
  const dates = Array.from({length: ticks}, (_, n) => {
    const i = Math.round(n * (points.length - 1) / (ticks - 1 || 1))
    const x = Math.max(left, Math.min(coords[i].x - 2.1 * font, right - 4.2 * font))
    return {x, label: points[i].date.slice(0, 7)}
  })
  const path = monthly ? coords.map(({x, y}, i) => {
    const h = points[i].value ? Math.max(1, height - y) : 0
    return `M${x - .3 * dx} ${height}v-${h}h${.6 * dx}v${h}Z`
  }).join('') : coords.map(({x, y}, i) =>
    y == null ? '' : (coords[i - 1]?.y == null ? 'M' : 'L') + x + ' ' + y).join('')
  return {left, right, grid, dates, dx, coords, path}
}

let observer
export function bindCharts(root, treasury, selection) {
  observer?.disconnect()
  const el = root.querySelector('[data-chart]')
  if (!el) return
  const key = el.dataset.chart, data = series(treasury, key, el.dataset)
  const {points, monthly, title} = data
  const plot = el.querySelector('.plot'), reading = el.querySelector('.reading')
  if (data.peak) {
    el.querySelector('.peak').innerHTML = `${t('chart.peak')} · ${figure(data.peakLabel, data.peakValue, key)} · <time>${esc(data.peak.date)}</time>`
  }
  if (!points.some(p => p.value != null)) {
    plot.replaceWith(t('chart.noHistory'))
    el.querySelector('[data-png]').remove()
    return
  }
  if (monthly) el.insertAdjacentHTML('beforeend', `<p class="hint">${esc(data.note)}</p>`)
  plot.setAttribute('aria-valuemax', points.length)
  let selected = selection ?? points.findLastIndex(p => p.value != null), graph
  function select(index) {
    selected = Math.min(points.length - 1, Math.max(0, index))
    el.dataset.selected = selected
    const p = points[selected], {x, y} = graph.coords[selected]
    const caption = p.date + ' · ' + p.detail
    const value = p.value == null ? t('overview.usdUnavailable') : money(p.value, data.unit)
    const label = p.value == null ? value : figure(title + ' · ' + caption, value, key)
    reading.innerHTML = label + `<span>${esc(caption)}</span>`
    plot.setAttribute('aria-valuenow', selected + 1)
    plot.setAttribute('aria-valuetext', caption + ' · ' + value)
    plot.querySelector('.guide').setAttribute('transform', `translate(${x},0)`)
    const dot = plot.querySelector('circle')
    dot.setAttribute('visibility', y == null ? 'hidden' : 'visible')
    if (y != null) dot.setAttribute('cy', y)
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
  plot.addEventListener('click', () => reading.querySelector('button')?.click())
  plot.addEventListener('keydown', event => {
    const moves = {ArrowLeft: selected - 1, ArrowRight: selected + 1, ArrowDown: selected - 1,
      ArrowUp: selected + 1, Home: 0, End: points.length - 1}
    if (Object.hasOwn(moves, event.key)) select(moves[event.key])
    else if (event.key === 'Enter' || event.key === ' ') reading.querySelector('button')?.click()
    else return
    event.preventDefault()
  })
  observer = new ResizeObserver(render)
  observer.observe(plot)
  render()
}
