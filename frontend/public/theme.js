// Apply saved appearance before styles paint; storage can be blocked by browser settings.
(() => {
  let theme
  try { theme = localStorage.getItem('jdmatch-theme') } catch { /* Use system preference. */ }
  if (theme !== 'light' && theme !== 'dark') theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#121b17' : '#eef1ed')
})()
