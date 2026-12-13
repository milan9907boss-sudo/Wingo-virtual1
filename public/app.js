
let timeLeft = 60;
let selectedChoice = null;

function updateTimer() {
    const timerEl = document.getElementById('timer');
    if (timerEl) {
        if (timeLeft < 0) {
            timeLeft = 60;
        }
        timerEl.innerText = `00:${timeLeft < 10 ? '0' : ''}${timeLeft}`;
        timeLeft--;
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
            statusEl.innerText = data.ok ? data.message : 'DB Error';
        }
    } catch (err) {
        const statusEl = document.getElementById('status');
        if (statusEl) {
            statusEl.innerText = 'Server connect hochhe na';
        }
    }
}

async function placeBet() {
    if (!selectedChoice) {
        alert('Please pick a color');
        return;
    }
    const betAmount = Number(document.getElementById('bet-amount').value);
    if (betAmount <= 0) {
        alert('Enter a valid amount');
        return;
    }

    try {
        const res = await fetch('/api/bet', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ choice: selectedChoice, amount: betAmount })
        });
        const data = await res.json();
        const statusEl = document.getElementById('status');
        if (statusEl) {
            statusEl.innerText = res.ok ? 'Bet Placed!' : `Error: ${data.error}`;
        }
        if (res.ok) {
            loadUserData();
        }
    } catch (err) {
        console.error(err);
    }
}

async function register(e) {
    e.preventDefault();
    const username = document.getElementById('username').value;
    const password = document.getElementById('password').value;

    try {
        const res = await fetch('/api/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        const data = await res.json();
        if (res.ok) {
            alert('Registered! Please login.');
        } else {
            alert(data.error);
        }
    } catch (err) {
        console.error(err);
    }
}

async function login(e) {
    e.preventDefault();
    const username = document.getElementById('username').value;
    const password = document.getElementById('password').value;

    try {
        const res = await fetch('/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        if (res.ok) {
            document.getElementById('auth-section').style.display = 'none';
            document.getElementById('game-section').style.display = 'block';
            loadUserData();
        } else {
            alert('Login failed');
        }
    } catch (err) {
        console.error(err);
    }
}

async function logout() {
    await fetch('/api/logout');
    document.getElementById('auth-section').style.display = 'block';
    document.getElementById('game-section').style.display = 'none';
}

async function loadUserData() {
    try {
        const res = await fetch('/api/me');
        if (res.ok) {
            const data = await res.json();
            document.getElementById('balance').innerText = data.balance;
            document.getElementById('period').innerText = data.period;

            const historyEl = document.getElementById('history');
            historyEl.innerHTML = data.history.map(item => `
                <div style="background:#1f2937; margin-bottom:6px; padding:8px; border-radius:6px; display:flex; justify-content:space-between;">
                    <span>Period: ${item.period}</span>
                    <span style="color:${item.color === 'green' ? '#10b981' : item.color === 'violet' ? '#8b5cf6' : '#ef4444'}; font-weight:bold;">
                        ${item.color.toUpperCase()}
                    </span>
                    <span>${item.result}</span>
                </div>
            `).join('');
        }
    } catch (err) {
        console.error(err);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    checkHealth();
    setInterval(updateTimer, 1000);
});

