// Static text, charts and downloads remain available without JavaScript.
const one = (selector, root = document) => root.querySelector(selector)
const fmt = value => Math.round(value).toLocaleString('en-US')
const menu = one('#menu'), contents = one('#toc')
function toggle(open) {
  menu.setAttribute('aria-expanded', String(open))
  one('span', menu).textContent = open ? '−' : '＋'
  contents.hidden = !open
}
menu.hidden = false
menu.onclick = () => toggle(contents.hidden)
contents.onclick = () => toggle(false)
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !contents.hidden) {
    toggle(false)
    menu.focus()
  }
})
document.addEventListener('click', event => {
  if (!event.target.closest('nav')) toggle(false)
})

function progress() {
  const height = document.documentElement.scrollHeight - innerHeight
  one('#progress').style.width = (height > 0 ? 100 * scrollY / height : 0) + '%'
}
addEventListener('scroll', progress, {passive: true})
progress()
window.va?.('pageview', {path: '/reports/2026/'})

for (const root of document.querySelectorAll('.explorer')) {
  const button = one('button', root), field = one('input', root)
  const count = one('output', root), rows = root.querySelectorAll('tbody tr')
  const limit = Number(button.dataset.limit)
  let full = false
  function update() {
    const term = field.value.toLowerCase().trim()
    let seen = 0
    rows.forEach((row, index) => {
      const show = term ? row.textContent.toLowerCase().includes(term) : full || index < limit
      row.hidden = !show
      if (show) seen++
    })
    button.setAttribute('aria-expanded', String(full || !!term))
    button.textContent = term ? 'Clear' : full ? 'Show fewer' : 'Show all'
    count.textContent = seen + ' of ' + rows.length
    progress()
  }
  field.oninput = update
  button.onclick = () => {
    full = field.value ? false : !full
    field.value = ''
    update()
  }
  one('.tools', root).hidden = false
  update()
}

function bindHistory(root, rows) {
  const svg = one('svg', root), input = one('input', root), output = one('output', root)
  const marker = one('.tracker', root)
  const {left, right, base, top, max} = svg.dataset
  const last = rows.length - 1
  function inspect(index, active = true) {
    const {date, epoch, treasuryAda, treasuryUsd} = rows[index]
    output.textContent = date + ' · Epoch ' + epoch + ' · ₳' + fmt(treasuryAda) + ' · $' + fmt(treasuryUsd)
    input.setAttribute('aria-valuetext', output.textContent)
    input.value = index
    marker.style.display = active ? '' : 'none'
    const x = Number(left) + index / last * (right - left)
    marker.setAttribute('transform', 'translate(' + x + ' 0)')
    marker.querySelectorAll('circle').forEach((circle, i) => {
      const value = i ? treasuryUsd : treasuryAda
      circle.setAttribute('cy', base - value * (base - top) / max)
    })
  }
  function point(event) {
    const rect = svg.getBoundingClientRect()
    const x = (event.clientX - rect.left) * svg.viewBox.baseVal.width / rect.width
    inspect(Math.round(Math.max(0, Math.min(1, (x - left) / (right - left))) * last))
  }
  svg.onpointermove = point
  svg.onpointerdown = point
  input.max = last
  input.oninput = () => inspect(input.valueAsNumber)
  one('.scrub', root).hidden = false
  inspect(last, false)
}

function bindModel(scenarios) {
  const baseline = scenarios.find(row => row.conversionPct === 0)
  const full = scenarios.find(row => row.conversionPct === 100)
  const slider = one('#mix')
  slider.oninput = () => {
    const fraction = slider.valueAsNumber / 100
    const saved = Math.round(fraction * full.withdrawalDifferenceUsd)
    one('#fraction').textContent = slider.value + '%'
    slider.setAttribute('aria-valuetext', slider.value + '%')
    one('#result').textContent = 'Total $' + fmt(baseline.withdrawalsUsd + saved) +
      ' · Preserved $' + fmt(saved) + ' · Separate contract estimate $' + fmt(fraction * full.separateContractDifferenceUsd)
  }
  one('.model').hidden = false
  slider.oninput()
}

// Only use the dated edition. Live ledger refreshes must never reprice the report.
async function enhance() {
  const response = await fetch(one('#export').href)
  if (!response.ok) throw Error('Report data unavailable')
  const {epochs, year, scenarios} = await response.json()
  const annual = epochs.filter(row => row.date.startsWith(year + '-'))
  for (const plot of document.querySelectorAll('.history')) {
    bindHistory(plot, plot.dataset.plot === 'annual' ? annual : epochs)
  }
  bindModel(scenarios)
}
enhance().catch(() => {
  one('.data-export').insertAdjacentHTML('beforebegin',
    '<p class="web minor" role="status">Interactive data could not load. The printed values and PDF remain available.</p>')
})
