const station = document.querySelector('.station-core strong');
const status = document.querySelector('.telemetry-top strong');
const messages = ['UNSTABLE', 'FLUCTUATING', 'NOMINAL', 'COMPROMISED'];

function updateTelemetry() {
  if (!station || !status) return;
  const stability = Math.floor(52 + Math.random() * 31);
  station.innerHTML = `${stability}<span>%</span>`;
  status.textContent = messages[Math.floor(Math.random() * messages.length)];
}

if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
  window.setInterval(updateTelemetry, 2800);
}
