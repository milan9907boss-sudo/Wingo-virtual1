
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
        console.error(err);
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

    const token = localStorage.getItem('token');
    if (!token) {
        alert('Please log in first');
        return;
    }

    try {
        const res = await fetch('/api/bet', {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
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
            alert('Registered! Please log in.');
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

        const data = await res.json();
        if (res.ok) {
            localStorage.setItem('token', data.token);
            alert('Login successful!');
            loadUserData();
        } else {
            alert(data.error);
        }
    } catch (err) {
        console.error(err);
    }
}

async function loadUserData() {
    const token = localStorage.getItem('token');
    if (!token) return;

    try {
        const res = await fetch('/api/state', {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.ok) {
            const data = await res.json();
            const balanceEl = document.getElementById('balance');
            if (balanceEl) {
                balanceEl.innerText = `Balance: ${data.user.balance}`;
            }
        }
    } catch (err) {
        console.error(err);
    }
}

setInterval(updateTimer, 1000);

