// Landing page: blueprint / whiteprint theme switch, remembered between visits.
const themeToggle = document.querySelector('.theme-toggle');
const themeMeta = document.querySelector('meta[name="theme-color"]');

function updateThemeControls(theme) {
  const isLight = theme === 'light';
  themeToggle.setAttribute('aria-pressed', String(isLight));
  themeToggle.textContent = isLight ? 'Blueprint' : 'Whiteprint';
  themeToggle.setAttribute('aria-label', `Switch to ${isLight ? 'blueprint (dark)' : 'whiteprint (light)'} theme`);
  themeMeta.setAttribute('content', isLight ? '#e4edf5' : '#173a6b');
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem('masked-theme', theme);
  } catch (error) {
    console.warn('Theme preference could not be saved.', error);
  }
  updateThemeControls(theme);
}

if (themeToggle) {
  updateThemeControls(document.documentElement.dataset.theme || 'dark');
  themeToggle.addEventListener('click', () => {
    setTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
  });
}
