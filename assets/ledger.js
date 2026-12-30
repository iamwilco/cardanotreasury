import {buildLedger, inspectionKey, loadChangelog, railNames} from './model.mjs'
import {bindCharts} from './charts.js'
import {$, amount, definitions, esc, figure, fmt, icon, link, site, stamp} from './ui.js'
import {initialFilters, pages, renderView, results} from './views.js'
import {drawer} from './inspect.js'
import {setupSearch} from './search.js'
import {citation, exportCard} from './share.js'

const main = $('main'), panel = $('#entity'), sheet = $('#sheet'), palette = $('#palette')
const root = document.documentElement
const directory = ['entities', 'people', 'proposals']
const rails = ['cip1694', 'contracts', 'catalyst']
const names = {...pages, search: 'Search', sources: 'Data sources', directory: 'Directory',
  rails: 'Rails', menu: 'Menu', cip1694: 'CIP-1694', defi: 'Cardano DeFi'}
let model, state, openSearch, timer

function preference(key, value) {
  root.dataset[key] = value
  try { localStorage.setItem('ct-' + key, value) } catch { /* Use in-memory settings. */ }
  syncPreferences()
}

function syncPreferences() {
  const compact = root.dataset.rail === 'compact'
  const dark = root.dataset.theme === 'dark'
  const collapse = $('#collapse'), theme = $('#theme')
  collapse.innerHTML = icon('panel')
  collapse.title = compact ? 'Expand navigation' : 'Collapse navigation'
  collapse.setAttribute('aria-label', collapse.title)
  collapse.setAttribute('aria-expanded', String(!compact))
  theme.innerHTML = icon(dark ? 'sun' : 'moon')
  theme.title = dark ? 'Switch to light theme' : 'Switch to dark theme'
  theme.setAttribute('aria-label', theme.title)
}

function navigation(keys, title = '') {
  return `<div class="nav-group">${title ? '<h2>' + title + '</h2>' : ''}${keys.map(navItem).join('')}</div>`
}

function navItem(key) {
  const attrs = `data-nav="${key}" aria-label="${names[key]}" title="${names[key]}"`
  const contents = icon(({cip1694: 'treasury', defi: 'chain'})[key] || key) + '<span>' + names[key] + '</span>'
  if (key === 'defi') return `<a ${attrs} href="https://cardanodefi.io" target="_blank" rel="noopener">${contents}${icon('out')}</a>`
  if (key === 'cip1694') return `<a ${attrs} href="?rail=cip1694#proposals">${contents}</a>`
  if (Object.hasOwn(pages, key)) return `<a ${attrs} href="#${key}">${contents}</a>`
  const shortcut = /Mac/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'
  return `<button ${attrs} aria-haspopup="dialog">${contents}${key === 'search' ? '<kbd>' + shortcut + '</kbd>' : ''}</button>`
}

function updateNav() {
  const active = state.view === 'proposals' && state.filters.group === 'cip1694' ? 'cip1694' : state.view
  const dock = active === 'changelog' ? 'menu' : active === 'overview' ? active : rails.includes(active) ? 'rails' : 'directory'
  for (const el of document.querySelectorAll('[data-nav]')) {
    if (el.dataset.nav === (el.closest('#dock') ? dock : active)) el.setAttribute('aria-current', 'page')
    else el.removeAttribute('aria-current')
  }
}

function header() {
  $('#views').innerHTML = navigation(['overview', 'search']) + navigation(directory, 'Directory') +
    navigation(rails, 'Funding rails') + navigation(['sources', 'changelog', 'defi'])
  $('#dock').innerHTML = ['overview', 'search', 'directory', 'rails', 'menu'].map(navItem).join('')
  const {macro, generatedAt} = model.treasury
  const price = macro.adaPriceUsd ? 'ADA ' + figure('ADA price', '$' + macro.adaPriceUsd, 'price', '$' + fmt(macro.adaPriceUsd, 4)) : ''
  $('#ticker').innerHTML = `${price}<span>Epoch <b>${fmt(macro.epoch)}</b></span>`
  $('#updated').innerHTML = `<span>Updated</span><time datetime="${esc(generatedAt)}">${stamp(generatedAt)}</time>`
  syncPreferences()
}

function openSheet(title, html, menu = false) {
  sheet.classList.toggle('menu', menu)
  sheet.innerHTML = `<div class="sheetHead"><h2 id="sheet-title">${title}</h2>
    <button data-close aria-label="Close dialog">${icon('close')}</button></div>${html}`
  sheet.showModal()
  sheet.scrollTop = 0
}

function showInfo(key) {
  const [title, definition, sources] = definitions[key]
  const {generatedAt, macro, cip1694} = model.treasury
  let context = ''
  if (key === 'snapshot') {
    context = `<p>${stamp(generatedAt)} · ${esc(macro.era)} era · Block ${fmt(macro.blockHeight)}</p>
      <h3>Public datasets</h3>${$('footer .data-files').outerHTML}${$('footer .lookup-note').outerHTML}`
  }
  if (key === 'ncl') {
    const period = cip1694.nclPeriods.find(p => p.status === 'Active')
    const revision = period.previousCeilingAda == null ? '' :
      ` The previous ceiling was ${amount(period.label + ' · Previous ceiling', period.previousCeilingAda, period.sourceUrl)}.`
    context = `<p>Epochs ${period.startEpoch}–${period.endEpoch}.${revision}</p>
      <div class="source-list">${link(period.sourceUrl, period.attribution)}</div>`
  }
  openSheet(title, `<p class="definition">${definition}</p>${context}<h3>Sources</h3>
    <div class="source-list">${sources.map(url => link(url, url)).join('')}</div>`)
}

function showMenu(key) {
  const theme = `<button data-theme-action>${$('#theme').innerHTML}${$('#theme').title}</button>`
  const contents = key === 'directory' ? navigation(directory) : key === 'rails' ? navigation(rails) :
    navigation(['sources', 'changelog', 'defi']) + theme
  openSheet(names[key], contents, true)
  updateNav()
}

function toast(text) {
  const el = $('#toast')
  const host = sheet.open ? sheet : panel.open ? panel : document.body
  host.append(el)
  el.textContent = text
  clearTimeout(timer)
  timer = setTimeout(() => { el.textContent = '' }, 2600)
}

async function copy(text, message) {
  try {
    await navigator.clipboard.writeText(text)
    toast(message)
  } catch {
    openSheet('Copy text', `<textarea readonly rows="6">${esc(text)}</textarea>`)
    sheet.querySelector('textarea').select()
  }
}

// The URL identifies the view and the record. The history entry owns the live
// filters and both scroll positions. Opening a record leaves the table mounted.
function route(url) {
  const hash = url.hash.slice(1)
  const view = Object.hasOwn(pages, hash) ? hash : 'overview'
  return {view, filters: initialFilters(view, url.searchParams), y: 0, top: 0, key: '', depth: 0}
}

function path(s) {
  const query = new URLSearchParams()
  const f = s.filters
  if (s.view === 'proposals') {
    if (model.recipients.has(f.query)) query.set('q', f.query)
    if (Object.hasOwn(railNames, f.group)) query.set('rail', f.group)
    if (f.fund) query.set('fund', f.fund)
    if (f.quarter) query.set('quarter', f.quarter)
    if (f.status === 'Completed') query.set('completed', '1')
    if (f.group === 'cip1694' && f.stage !== 'enacted') query.set('stage', f.stage)
  }
  if (s.view === 'catalyst' && f.group !== 'funds') {
    query.set('group', f.group)
    if (f.fund) query.set('fund', f.fund)
  }
  if (s.key) query.set('inspect', s.key)
  return '/' + (query.size ? '?' + query.toString().replaceAll('%3A', ':') : '') + '#' + s.view
}

function save() {
  state.y = window.scrollY
  state.top = panel.scrollTop
  history.replaceState(state, '', path(state))
}

function render() {
  main.innerHTML = renderView(model, state.view, state.filters)
  bindCharts(main, model.treasury)
}

function show(next, redraw = false) {
  palette.close()
  sheet.close()
  $('#toast').textContent = ''
  document.body.append($('#toast'))
  const previous = state
  state = next
  const {view, key, depth, filters} = state
  if (!key) panel.close()
  if (redraw || previous?.view !== view || JSON.stringify(previous?.filters) !== JSON.stringify(filters)) {
    render()
    if (previous && !key) main.focus({preventScroll: true})
  }
  updateNav()
  const title = model.index.get(key)?.title || pages[view]
  document.title = title + ' · Cardano Treasury'
  if (key) {
    panel.innerHTML = drawer(model, key, depth)
    if (!panel.open) panel.showModal()
    panel.querySelector('[data-dismiss]').focus({preventScroll: true})
    panel.scrollTop = state.top
  }
  window.scrollTo(0, state.y)
  if (previous?.view !== view && Object.hasOwn(pages, view)) {
    window.va?.('pageview', {path: view === 'overview' ? '/' : '/' + view})
  }
}

function push(next) {
  save()
  history.pushState(next, '', path(next))
  show(next)
}

function inspect(key) {
  if (key === state.key) return
  push({...state, y: window.scrollY, key, top: 0, depth: state.depth + 1})
}

function dismiss() {
  if (state.depth) history.go(-state.depth)
}

function restore() {
  const url = new URL(location.href)
  const next = route(url)
  const key = inspectionKey(model.index, next.view, url.searchParams.get('inspect'))
  // Give a pasted deep link a local close destination as well.
  history.replaceState(next, '', path(next))
  show(next, true)
  if (key) inspect(key)
}

function refresh(full = false) {
  const {view, filters} = state
  if (full) render()
  else $('#ledger-results').innerHTML = results(model, view, filters)
  updateNav()
  save()
}

function filter(input) {
  const f = state.filters
  f[input.dataset.filter] = input.value
  f.page = 0
  if (state.view === 'proposals' && input.dataset.filter === 'fund' && input.value) {
    f.group = 'catalyst'
    const validStatus = model.directory.proposals.some(p => p.rail === 'catalyst' && p.status === f.status)
    if (!validStatus) f.status = ''
    refresh(true)
    $('[data-filter=fund]').focus({preventScroll: true})
  } else {
    refresh()
    if (input.dataset.filter === 'sort') $('[data-filter=sort]').focus({preventScroll: true})
  }
}

function onClick(event) {
  const target = event.target
  const dialog = target.closest('dialog')
  if (target === dialog) {
    const r = dialog.getBoundingClientRect()
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) {
      if (dialog === panel) dismiss()
      else dialog.close()
    }
    return
  }
  const a = target.closest('a')
  if (a) {
    if (a.target || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (a.classList.contains('skip')) return main.focus()
    return push(route(new URL(a.getAttribute('href'), location.origin)))
  }
  const button = target.closest('button')
  if (!button) {
    if (!target.closest('input,select,label') && !window.getSelection().toString()) {
      target.closest('tbody tr,.connection')?.querySelector('.inspect-name,a')?.click()
    }
    return
  }
  const d = button.dataset
  if (button.id === 'collapse') return preference('rail', root.dataset.rail === 'compact' ? 'full' : 'compact')
  if (button.id === 'theme' || 'themeAction' in d) {
    sheet.close()
    return preference('theme', root.dataset.theme === 'dark' ? 'light' : 'dark')
  }
  if ('close' in d) return dialog.close()
  if ('dismiss' in d) return dismiss()
  if ('back' in d) return history.back()
  if (d.info) return showInfo(d.info)
  if (d.nav === 'sources') return showInfo('snapshot')
  if (d.nav === 'search' || d.address) return openSearch(d.address)
  if (d.nav) return showMenu(d.nav)
  if (d.inspect) return inspect(d.inspect)
  if (d.jump) return panel.querySelector('[data-ledger="' + d.jump + '"]').scrollIntoView({block: 'start'})
  if ('copyBalance' in d) return $('.balance .primary .number').click()
  if ('permalink' in d) return copy(site + path(state), 'Link copied')
  if (d.copy) return copy(citation(d, model.treasury.generatedAt, path(state)), 'Copied with source')
  if ('png' in d) {
    const chart = button.closest('[data-chart]')?.dataset
    exportCard(model, state.view, state.key, chart).catch(() => toast('Could not export this PNG. Please retry.'))
    return
  }
  const f = state.filters
  if ('reset' in d || d.group || d.stage) {
    const params = new URLSearchParams()
    if (d.stage) {
      params.set('rail', 'cip1694')
      params.set('stage', d.stage)
    }
    if (state.view === 'catalyst' && d.group) {
      params.set('group', d.group)
      params.set('fund', f.fund)
    }
    state.filters = initialFilters(state.view, params)
    if ((d.group || d.stage) && d.group !== 'funds') {
      if (d.group) state.filters.group = d.group
      state.filters.query = f.query
    }
    refresh(true)
    const focus = d.stage ? '[data-stage="' + d.stage + '"]' : d.group ? '[data-group="' + d.group + '"]' : 'input'
    main.querySelector(focus)?.focus({preventScroll: true})
  } else if (d.sort) {
    const mobile = button.closest('.mobile-sort')
    f.desc = f.sort === d.sort ? !f.desc : !['name', 'title', 'source', 'status', 'id'].includes(d.sort)
    f.sort = d.sort
    f.page = 0
    refresh()
    main.querySelector((mobile ? '.mobile-sort' : 'th') + ' [data-sort="' + d.sort + '"]').focus({preventScroll: true})
  } else if (d.page) {
    f.page += Number(d.page)
    refresh()
    $('#ledger-results').scrollIntoView()
  }
}

async function read(file) {
  const response = await fetch('data/' + file + '.json')
  if (!response.ok) throw Error('Data unavailable')
  return response.json()
}

async function start() {
  try {
    const [treasury, directory, changelog] = await Promise.all([
      read('treasury'), read('directory'), loadChangelog().catch(() => null)
    ])
    model = buildLedger(treasury, directory)
    model.changelog = changelog
  } catch {
    main.innerHTML = '<h1>Snapshot unavailable</h1><p>Both data files must load and share the same timestamp. <button data-retry>Try again</button></p>'
    $('[data-retry]').addEventListener('click', () => location.reload())
    return
  }
  history.scrollRestoration = 'manual'
  header()
  openSearch = setupSearch(model, inspect)
  document.addEventListener('click', onClick)
  main.addEventListener('input', e => { if (e.target.matches('input[data-filter]')) filter(e.target) })
  main.addEventListener('change', e => { if (e.target.matches('select[data-filter]')) filter(e.target) })
  panel.addEventListener('cancel', e => { e.preventDefault(); dismiss() })
  window.addEventListener('popstate', event => {
    if (event.state?.filters?.stage) show(event.state)
    else restore()
  })
  if (history.state?.filters?.stage) show(history.state)
  else restore()
}

start()
