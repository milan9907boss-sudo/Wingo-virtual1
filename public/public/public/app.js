let timeLeft = 60;
let selectedChoice = null;

function updateTimer() {
  const timerEl = document.getElementById('timer');
  if (timerEl) {
    timerEl.innerText = `00:${timeLeft < 10 ? '0' + timeLeft : timeLeft}`;
  }
  timeLeft--;
  if (timeLeft < 0) {
    timeLeft = 60;
    checkHealth();
  }
}

function selectColor(color) {
  selectedChoice = color;
  const statusEl = document.getElementById('status');
  if (statusEl) {
    statusEl.innerText = `Selected: ${color.toUpperCase()}`;
  }
}

async function checkHealth() {
  try {
    const res = await fetch('/api/health');
    const data = await res.json();
    const statusEl = document.getElementById('status');
    if (statusEl) {
      statusEl.innerText = data.ok ? data.message : 'DB Error: ' + data.error;
    }
  } catch (err) {
    const statusEl = document.getElementById('status');
    if (statusEl) {
      statusEl.innerText = 'Server connect hochhe na';
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  checkHealth();
  setInterval(updateTimer, 1000);
});
