import {detectLang, getLang, loadLanguage, t} from './i18n.mjs'
import {bindAccount} from './account.js'
import {drepParams, switchBasis, voteHeading, voteRows} from './dreps.js'
import {buildLedger, drepLoader, inspectionKey, loadChangelog, railNames} from './model.mjs'
import {updateHedge} from './health.js'
import {bindCharts} from './charts.js'
import {localizeArchiveSearch} from './cdh.js'
import {$, amount, esc, figure, fmt, icon, languageSelect, link, nclTitle, site, sources, stamp} from './ui.js'
import {initialFilters, pages, renderView, results} from './views.js'
import {drawer} from './inspect.js'
import {setupSearch} from './search.js'
import {citation, exportCard} from './share.js'

const main = $('main'), panel = $('#entity'), sheet = $('#sheet'), palette = $('#palette')
const root = document.documentElement
const directory = ['entities', 'people', 'proposals', 'dreps']
const rails = ['cip1694', 'contracts', 'catalyst', 'cdh']
const resources = ['reports', 'sources', 'changelog', 'defi']
let model, state, search, timer, loadDreps, pendingDreps
const narrow = matchMedia('(max-width: 540px)')

function searchPrompt() {
  $('#query').placeholder = t(narrow.matches ? 'search.short' : 'search.placeholder')
}

function translateChrome() {
  root.lang = root.dataset.lang = getLang()
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n)
  for (const el of document.querySelectorAll('[data-aria]')) el.setAttribute('aria-label', t(el.dataset.aria))
  searchPrompt()
  $('#language').innerHTML = languageSelect()
}

// Preserve the active language when a navigation link opens in another tab.
function localizeLinks(container) {
  for (const link of container.querySelectorAll('a[href]:not([target]):not(.skip)')) {
    const url = new URL(link.getAttribute('href'), location.origin)
    if (url.origin !== location.origin || !url.hash) continue
    if (getLang() === 'en') url.searchParams.delete('lang')
    else url.searchParams.set('lang', getLang())
    link.setAttribute('href', url.search + url.hash)
  }
}

async function switchLanguage(select) {
  const requested = select.value, previous = getLang()
  if (requested === previous) return
  const host = select.closest('dialog,header')
  const selectors = document.querySelectorAll('[data-language]')
  for (const el of selectors) el.disabled = true
  const next = await loadLanguage(requested).catch(() => null)
  if (next !== requested) {
    await loadLanguage(previous)
    for (const el of selectors) {
      el.value = previous
      el.disabled = false
    }
    return toast(t('action.languageError'))
  }
  try { localStorage.setItem('ct-lang', next) } catch { /* Storage is optional. */ }
  const y = window.scrollY, top = panel.scrollTop, sheetTop = sheet.scrollTop
  const selection = main.querySelector('[data-chart]')?.dataset.selected
  document.body.append($('#toast'))
  $('#toast').textContent = ''
  translateChrome()
  header()
  render(selection == null ? undefined : Number(selection))
  updateNav()
  renderRecord()
  panel.scrollTop = top
  if (sheet.open) {
    if (sheet.dataset.menu) showMenu(sheet.dataset.menu)
    else if (sheet.dataset.info) showInfo(sheet.dataset.info)
    sheet.scrollTop = sheetTop
  }
  search.refresh()
  host.querySelector('[data-language]')?.focus({preventScroll: true})
  window.scrollTo(0, y)
  save()
}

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
  collapse.title = compact ? t('nav.expandNav') : t('nav.collapseNav')
  collapse.setAttribute('aria-label', collapse.title)
  collapse.setAttribute('aria-expanded', String(!compact))
  theme.innerHTML = icon(dark ? 'sun' : 'moon')
  theme.title = dark ? t('nav.lightTheme') : t('nav.darkTheme')
  theme.setAttribute('aria-label', theme.title)
}

function navigation(keys, title = '') {
  return `<div class="nav-group">${title ? '<h2>' + title + '</h2>' : ''}${keys.map(navItem).join('')}</div>`
}

function navItem(key) {
  const attrs = `data-nav="${key}" aria-label="${t('nav.' + key)}" title="${t('nav.' + key)}"`
  const contents = icon(({cip1694: 'treasury', defi: 'chain'})[key] || key) + '<span>' + t('nav.' + key) + '</span>'
  if (key === 'reports') return `<a ${attrs} href="/reports/2026/" hreflang="en" target="_blank" rel="noopener">${contents}${icon('out')}</a>`
  if (key === 'defi') return `<a ${attrs} href="https://cardanodefi.io" target="_blank" rel="noopener">${contents}${icon('out')}</a>`
  if (key === 'cip1694') return `<a ${attrs} href="?rail=cip1694#proposals">${contents}</a>`
  if (pages.includes(key)) return `<a ${attrs} href="#${key}">${contents}</a>`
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
  localizeArchiveSearch(model)
  $('#views').innerHTML = navigation(['overview', 'search']) + navigation(directory, t('nav.directory')) +
    navigation(rails, t('nav.fundingRails')) + navigation(resources)
  $('#dock').innerHTML = ['overview', 'search', 'directory', 'rails', 'menu'].map(navItem).join('')
  const {macro} = model.treasury
  const price = macro.adaPriceUsd ? 'ADA ' + figure(t('def.price.title'), '$' + macro.adaPriceUsd, 'price', '$' + fmt(macro.adaPriceUsd, 4)) : ''
  $('#ticker').innerHTML = `${price}<span>${t('site.epoch')} <b>${fmt(macro.epoch)}</b></span>`
  syncPreferences()
  localizeLinks($('#rail'))
  localizeLinks($('header'))
  localizeLinks($('#dock'))
}

function openSheet(title, html, menu = '', info = '') {
  sheet.dataset.info = info
  sheet.dataset.menu = menu
  sheet.classList.toggle('menu', !!menu)
  sheet.innerHTML = `<div class="sheetHead"><h2 id="sheet-title">${title}</h2>${info ? languageSelect() : ''}
    <button data-close aria-label="${t('action.closeDialog')}">${icon('close')}</button></div>${html}`
  if (!sheet.open) sheet.showModal()
  localizeLinks(sheet)
  sheet.scrollTop = 0
}

function showInfo(key) {
  const {generatedAt, macro, cip1694} = model.treasury
  let context = ''
  if (key === 'snapshot') {
    const meta = t('sheet.snapshotMeta', {stamp: stamp(generatedAt), era: esc(macro.era), block: fmt(macro.blockHeight)})
    context = `<p>${meta}</p><h3>${t('sheet.publicDatasets')}</h3>${$('footer .data-files').outerHTML}${$('footer .lookup-note').outerHTML}
      <div class="archive-notice">${t('cdh.boundary')} ${link(model.treasury.cdh.sourceUrl, t('nav.cdh'))}</div>`
  }
  if (key === 'ncl') {
    const period = cip1694.nclPeriods.find(p => p.status === 'Active')
    const epochs = t('overview.nclEpochs', {start: period.startEpoch, end: period.endEpoch})
    const revision = period.previousCeilingAda == null ? '' : t('overview.nclPreviousCeiling', {
      amount: amount(nclTitle(period) + ' · ' + t('overview.previousCeiling'), period.previousCeilingAda, period.sourceUrl)
    })
    context = `<p>${epochs} ${revision}</p><div class="source-list">${link(period.sourceUrl, period.attribution)}</div>`
  }
  openSheet(t('def.' + key + '.title'), `<p class="definition">${t('def.' + key + '.body')}</p>${context}<h3>${t('sheet.sources')}</h3>
    <div class="source-list">${sources[key].map(url => link(url, url)).join('')}</div>`, '', key)
}

function showMenu(key) {
  const theme = `<button data-theme-action>${$('#theme').innerHTML}${$('#theme').title}</button>`
  const contents = key === 'directory' ? navigation(directory) : key === 'rails' ? navigation(rails) :
    navigation(resources) + languageSelect(true) + theme
  openSheet(t('nav.' + key), contents, key)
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
    openSheet(t('action.copyTextTitle'), `<textarea readonly rows="6">${esc(text)}</textarea>`)
    sheet.querySelector('textarea').select()
  }
}

// The URL identifies the view and the record. The history entry owns the live
// filters and both scroll positions. Opening a record leaves the table mounted.
function route(url) {
  const hash = url.hash.slice(1)
  const view = pages.includes(hash) ? hash : 'overview'
  return {view, filters: initialFilters(view, url.searchParams), y: 0, top: 0, key: '', depth: 0}
}

function path(s) {
  const query = new URLSearchParams()
  if (getLang() !== 'en') query.set('lang', getLang())
  const f = s.filters
  if (s.view === 'dreps') drepParams(f, query)
  if (s.view === 'proposals') {
    if (model.recipients.has(f.query)) query.set('q', f.query)
    if (Object.hasOwn(railNames, f.group)) query.set('rail', f.group)
    if (f.fund) query.set('fund', f.fund)
    if (f.quarter) query.set('quarter', f.quarter)
    if (f.status === 'Completed') query.set('completed', '1')
    if (f.group === 'cip1694' && f.stage !== 'enacted') query.set('stage', f.stage)
  }
  if (s.view === 'contracts' && f.group !== 'all') query.set('group', f.group)
  if (s.view === 'catalyst' && f.group !== 'funds') {
    query.set('group', f.group)
    if (f.fund) query.set('fund', f.fund)
  }
  if (s.view === 'cdh') {
    if (f.group !== 'all') query.set('program', f.group)
    if (f.currency) query.set('currency', f.currency)
    if (f.status) query.set('status', f.status)
    if (f.hideOperational) query.set('hideOperational', '1')
  }
  if (s.key) query.set('inspect', s.key)
  return '/' + (query.size ? '?' + query.toString().replaceAll('%3A', ':') : '') + '#' + s.view
}

function save() {
  state.y = window.scrollY
  state.top = panel.scrollTop
  history.replaceState(state, '', path(state))
}

function render(selection) {
  const {generatedAt} = state.view === 'dreps' && model.drepData ? model.drepData : model.treasury
  $('#updated').innerHTML = `<span>${t('site.updated')}</span><time datetime="${esc(generatedAt)}">${stamp(generatedAt)}</time>`
  main.innerHTML = renderView(model, state.view, state.filters)
  if (state.view === 'dreps') bindAccount(main, model)
  bindCharts(main, model.treasury, selection)
  localizeLinks(main)
}

function needsVotes(key) {
  return key.startsWith('drep:') || model.index.get(key)?.group === 'cip1694'
}

function ensureDreps() {
  if (model.drepData || pendingDreps) return
  pendingDreps = loadDreps().then(() => {
    pendingDreps = null
    if (state.view === 'dreps') {
      render()
      window.scrollTo(0, state.y)
    }
    if (needsVotes(state.key)) {
      const top = panel.scrollTop || state.top
      const focused = panel.contains(document.activeElement)
      if (panel.contains($('#toast'))) document.body.append($('#toast'))
      renderRecord()
      if (focused) panel.querySelector('[data-dismiss]').focus({preventScroll:true})
      panel.scrollTop = top
    }
    search.refresh()
  })
}

function show(next, redraw = false) {
  palette.close()
  sheet.close()
  $('#toast').textContent = ''
  document.body.append($('#toast'))
  const previous = state
  state = next
  const {view, key, filters} = state
  if (view === 'dreps' || needsVotes(key)) ensureDreps()
  if (!key) panel.close()
  if (redraw || previous?.view !== view || JSON.stringify(previous?.filters) !== JSON.stringify(filters)) {
    render()
    if (previous && !key) main.focus({preventScroll: true})
  }
  updateNav()
  renderRecord()
  if (key) {
    if (!panel.open) panel.showModal()
    panel.querySelector('[data-dismiss]').focus({preventScroll: true})
    panel.scrollTop = state.top
  }
  window.scrollTo(0, state.y)
  if (previous?.view !== view && pages.includes(view)) {
    window.va?.('pageview', {path: view === 'overview' ? '/' : '/' + view})
  }
}

function renderRecord() {
  const {key, view, depth} = state
  const title = model.index.get(key)?.title || t('nav.' + view)
  document.title = title + ' · ' + t('site.title')
  if (key) panel.innerHTML = drawer(model, key, depth, state.voteFilters)
}

function push(next) {
  save()
  history.pushState(next, '', path(next))
  show(next)
}

function inspect(key) {
  if (key === state.key) return
  push({...state, y: window.scrollY, key, voteFilters: {}, top: 0, depth: state.depth + 1})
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
  else {
    $('#ledger-results').innerHTML = results(model, view, filters)
    localizeLinks($('#ledger-results'))
  }
  updateNav()
  save()
}

function filter(input) {
  const f = state.filters
  f[input.dataset.filter] = input.type === 'checkbox' ? input.checked : input.value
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
    if (a.dataset.inspect) return inspect(a.dataset.inspect)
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
  if ('drRetry' in d) return ensureDreps()
  if (d.basis) {
    state.filters.basis = d.basis
    switchBasis(model.drepData, d.basis)
    return save()
  }
  if ('dismiss' in d) return dismiss()
  if ('back' in d) return history.back()
  if (d.info) return showInfo(d.info)
  if (d.nav === 'sources') return showInfo('snapshot')
  if (d.nav === 'search' || d.address) return search.open(d.address)
  if (d.nav) return showMenu(d.nav)
  if (d.inspect) return inspect(d.inspect)
  if (button.classList.contains('archive-jump')) {
    const archive = $('#profile-archive')
    archive.focus({preventScroll: true})
    return archive.scrollIntoView({block: 'start'})
  }
  if (d.jump) return panel.querySelector('[data-ledger="' + d.jump + '"]').scrollIntoView({block: 'start'})
  if ('copyBalance' in d) return $('.balance .primary .number').click()
  if ('permalink' in d) return copy(site + path(state), t('action.linkCopied'))
  if (d.copy) {
    const source = d.source === 'dreps' ? model.drepData : model.treasury
    return copy(citation(d, source.generatedAt, path(state)), t('action.copiedWithSource'))
  }
  if ('png' in d) {
    const chart = button.closest('[data-chart]')?.dataset
    exportCard(model, state.view, state.key, chart, state.filters.basis, d.drepChart).catch(() => toast(t('action.pngError')))
    return
  }
  const f = state.filters
  if (d.range || d.unit) {
    const key = d.range ? 'range' : 'unit'
    if (f[key] === d[key]) return
    const chart = button.closest('[data-chart]')
    const index = Number(chart.dataset.selected)
    const {treasuryHistory, treasuryHistoryAll} = model.treasury.macro
    const offset = treasuryHistoryAll.length - treasuryHistory.length
    const shift = d.range === 'all' ? offset : d.range === '1y' ? -offset : 0
    f[key] = d[key]
    render(Number.isFinite(index) ? index + shift : undefined)
    main.querySelector('button[data-' + key + '="' + d[key] + '"]').focus({preventScroll: true})
    save()
    return
  }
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
    state.filters = ['cdh', 'contracts'].includes(state.view) && d.group ? {...f, page: 0} : initialFilters(state.view, params)
    if ((d.group || d.stage) && d.group !== 'funds') {
      if (d.group) state.filters.group = d.group
      state.filters.query = f.query
    }
    refresh(true)
    const focus = d.stage ? '[data-stage="' + d.stage + '"]' : d.group ? '[data-group="' + d.group + '"]' : 'input[data-filter]'
    main.querySelector(focus)?.focus({preventScroll: true})
  } else if (d.sort) {
    const mobile = button.closest('.mobile-sort')
    f.desc = f.sort === d.sort ? !f.desc : !['name', 'title', 'source', 'status', 'id', 'grantee', 'program'].includes(d.sort)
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
  let stored
  try { stored = localStorage.getItem('ct-lang') } catch { /* Storage is optional. */ }
  const lang = detectLang({search: location.search, stored, navigatorLangs: navigator.languages})
  try {
    await loadLanguage(lang).catch(() => loadLanguage('en'))
    translateChrome()
    const [treasury, directory, changelog] = await Promise.all([
      read('treasury'), read('directory'), loadChangelog().catch(() => null)
    ])
    model = buildLedger(treasury, directory)
    model.changelog = changelog
  } catch {
    // These elements also have readable defaults if even the base dictionary failed.
    main.replaceChildren(...$('#load-error').children)
    $('[data-retry]').addEventListener('click', () => location.reload())
    return
  }
  history.scrollRestoration = 'manual'
  header()
  loadDreps = drepLoader(model, read)
  search = setupSearch(model, inspect, ensureDreps)
  narrow.addEventListener('change', searchPrompt)
  document.addEventListener('click', onClick)
  document.addEventListener('change', e => { if (e.target.matches('[data-language]')) switchLanguage(e.target) })
  main.addEventListener('input', ({target}) => {
    if (target.matches('input[data-filter]')) filter(target)
    if (target.id === 'hedge') {
      state.filters.hedge = target.valueAsNumber
      updateHedge(target, model.treasury.health.purchasingPower)
    }
  })
  main.addEventListener('change', e => { if (e.target.id === 'hedge') save() })
  main.addEventListener('change', e => { if (e.target.matches('select[data-filter]')) filter(e.target) })
  panel.addEventListener('change', ({target}) => {
    if (!target.dataset.vote) return
    state.voteFilters[target.dataset.vote] = target.value
    const record = model.index.get(state.key).row
    $('#drep-votes-heading').textContent = voteHeading(model, record, state.voteFilters)
    $('#drep-votes').innerHTML = voteRows(model, record, state.voteFilters)
    save()
  })
  panel.addEventListener('cancel', e => { e.preventDefault(); dismiss() })
  window.addEventListener('popstate', event => {
    if (event.state?.filters?.stage) {
      show(event.state)
      history.replaceState(state, '', path(state))
    }
    else restore()
  })
  if (history.state?.filters?.stage) {
    show(history.state)
    history.replaceState(state, '', path(state))
  }
  else restore()
}

start()
