/* Keep in sync with THEME_PREFERENCE_KEY / resolveTheme() in public/theme.js */
(function () {
  function systemDark() {
    try {
      return !!(
        window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: dark)').matches
      )
    } catch (_) {
      return false
    }
  }
  function apply(resolved) {
    document.documentElement.dataset.theme = resolved
    document.documentElement.style.colorScheme = resolved
  }
  try {
    var key = 'privfina.theme_preference.v1'
    var pref = localStorage.getItem(key)
    if (pref !== 'light' && pref !== 'dark' && pref !== 'system') {
      pref = 'system'
    }
    var dark = pref === 'dark' || (pref === 'system' && systemDark())
    apply(dark ? 'dark' : 'light')
  } catch (e) {
    apply(systemDark() ? 'dark' : 'light')
  }
})()
