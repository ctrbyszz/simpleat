const flash = document.getElementById('flash');
const approvedGrid = document.getElementById('approvedGrid');
const myServers = document.getElementById('myServers');
const pendingGrid = document.getElementById('pendingGrid');
const authSection = document.getElementById('authSection');
const homeSection = document.getElementById('homeSection');
const dashboardSection = document.getElementById('dashboardSection');
const moderationSection = document.getElementById('moderationSection');
const authTitle = document.getElementById('authTitle');
const authForm = document.getElementById('authForm');

const loginBtn = document.getElementById('loginBtn');
const registerBtn = document.getElementById('registerBtn');
const dashboardBtn = document.getElementById('dashboardBtn');
const moderationBtn = document.getElementById('moderationBtn');
const logoutBtn = document.getElementById('logoutBtn');

let mode = 'login';
let currentUser = null;

function showFlash(message, isError = false) {
  flash.textContent = message;
  flash.classList.remove('hidden', 'error', 'success');
  flash.classList.add(isError ? 'error' : 'success');
}

function clearFlash() {
  flash.classList.add('hidden');
  flash.textContent = '';
}

function showOnly(section) {
  [homeSection, authSection, dashboardSection, moderationSection].forEach((el) => el.classList.add('hidden'));
  section.classList.remove('hidden');
}

function updateNav() {
  const isAuthed = Boolean(currentUser);
  loginBtn.classList.toggle('hidden', isAuthed);
  registerBtn.classList.toggle('hidden', isAuthed);
  dashboardBtn.classList.toggle('hidden', !isAuthed);
  logoutBtn.classList.toggle('hidden', !isAuthed);
  moderationBtn.classList.toggle('hidden', !isAuthed || currentUser.role !== 'moderator');
}

function card(server) {
  return `<article class="card">
    <h4>${server.serverName}</h4>
    <p><strong>Address:</strong> ${server.serverAddress}</p>
    <p>${server.description}</p>
    <p><strong>Status:</strong> <span class="status ${server.status}">${server.status}</span></p>
    ${server.ownerName ? `<p>By: ${server.ownerName}</p>` : ''}
    ${server.moderatorNote ? `<p>Moderator note: ${server.moderatorNote}</p>` : ''}
  </article>`;
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data;
}

async function loadApproved() {
  const data = await fetchJson('/api/servers');
  approvedGrid.innerHTML = data.servers.length
    ? data.servers.map(card).join('')
    : '<p class="card">No approved servers yet.</p>';
}

async function loadMyServers() {
  const data = await fetchJson('/api/my-servers');
  myServers.innerHTML = data.servers.length ? data.servers.map(card).join('') : '<p class="card">No submissions yet.</p>';
}

async function loadPending() {
  const data = await fetchJson('/api/mod/pending');
  pendingGrid.innerHTML = data.pending.length
    ? data.pending
        .map(
          (s) => `<article class="card">
            <h4>${s.serverName}</h4>
            <p><strong>Owner:</strong> ${s.ownerName}</p>
            <p><strong>Address:</strong> ${s.serverAddress}</p>
            <p>${s.description}</p>
            <label>Note <input id="note-${s.id}" placeholder="Optional moderator note" /></label>
            <div class="mod-actions">
              <button class="btn" onclick="review(${s.id}, 'approved')">Approve</button>
              <button class="btn danger" onclick="review(${s.id}, 'rejected')">Reject</button>
            </div>
          </article>`,
        )
        .join('')
    : '<p class="card">No pending submissions.</p>';
}

window.review = async (serverId, decision) => {
  try {
    const note = document.getElementById(`note-${serverId}`).value;
    await fetchJson('/api/mod/review', {
      method: 'POST',
      body: JSON.stringify({ serverId, decision, note }),
    });
    showFlash(`Submission ${decision}.`);
    await Promise.all([loadPending(), loadApproved()]);
  } catch (error) {
    showFlash(error.message, true);
  }
};

authForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFlash();
  const form = new FormData(authForm);
  const payload = Object.fromEntries(form.entries());

  try {
    await fetchJson(`/api/${mode}`, { method: 'POST', body: JSON.stringify(payload) });
    await bootstrap();
    showFlash(mode === 'login' ? 'Logged in.' : 'Registered successfully.');
    showOnly(dashboardSection);
    await loadMyServers();
  } catch (error) {
    showFlash(error.message, true);
  }
});

document.getElementById('submitServerForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFlash();
  const payload = Object.fromEntries(new FormData(event.target).entries());

  try {
    await fetchJson('/api/servers', { method: 'POST', body: JSON.stringify(payload) });
    event.target.reset();
    showFlash('Server submitted for moderation.');
    await loadMyServers();
  } catch (error) {
    showFlash(error.message, true);
  }
});

loginBtn.addEventListener('click', () => {
  mode = 'login';
  authTitle.textContent = 'Login';
  showOnly(authSection);
});

registerBtn.addEventListener('click', () => {
  mode = 'register';
  authTitle.textContent = 'Register';
  showOnly(authSection);
});

dashboardBtn.addEventListener('click', async () => {
  showOnly(dashboardSection);
  await loadMyServers();
});

moderationBtn.addEventListener('click', async () => {
  showOnly(moderationSection);
  await loadPending();
});

logoutBtn.addEventListener('click', async () => {
  await fetchJson('/api/logout', { method: 'POST' });
  await bootstrap();
  showFlash('Logged out.');
  showOnly(homeSection);
});

async function bootstrap() {
  const me = await fetchJson('/api/me');
  currentUser = me.user;
  updateNav();
  await loadApproved();
}

bootstrap().catch(() => showFlash('Failed to load app.', true));
