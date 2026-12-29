// Apply saved settings before the stylesheet paints.
try {
  for (const key of ['theme', 'rail']) {
    const value = localStorage.getItem('ct-' + key)
    if (value) document.documentElement.dataset[key] = value
  }
} catch { /* Storage is optional. */ }
