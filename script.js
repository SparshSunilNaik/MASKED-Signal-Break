const station = document.querySelector('.station-core strong');
const status = document.querySelector('.telemetry-top strong');
const themeToggle = document.querySelector('.theme-toggle');
const themeLabel = document.querySelector('.theme-label');
const themeIcon = document.querySelector('.theme-icon');
const themeMeta = document.querySelector('meta[name="theme-color"]');
const messages = ['UNSTABLE', 'FLUCTUATING', 'NOMINAL', 'COMPROMISED'];

function updateThemeControls(theme) {
  const isLight = theme === 'light';
  themeToggle.setAttribute('aria-pressed', String(isLight));
  themeToggle.setAttribute('aria-label', `Switch to ${isLight ? 'dark' : 'light'} mode`);
  themeLabel.textContent = `${isLight ? 'Dark' : 'Light'} mode`;
  themeIcon.textContent = isLight ? '☾' : '☼';
  themeMeta.setAttribute('content', isLight ? '#f4f7f8' : '#07090d');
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

function updateTelemetry() {
  if (!station || !status) return;
  const stability = Math.floor(52 + Math.random() * 31);
  station.innerHTML = `${stability}<span>%</span>`;
  status.textContent = messages[Math.floor(Math.random() * messages.length)];
}

if (!window.matchMedia || !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
  window.setInterval(updateTelemetry, 2800);
}
