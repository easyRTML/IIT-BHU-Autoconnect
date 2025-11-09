function setDot(status) {
  const dot = document.getElementById('status-dot');
  dot.classList.remove('online', 'offline');
  if (status === 'Online') dot.classList.add('online');
  else if (status === 'Offline') dot.classList.add('offline');
}

function setMeta() {
  chrome.storage.local.get(['lastCheck', 'loginAttempts', 'nextRetryInSec', 'lastAction'], (d) => {
    const meta = [];
    if (d.lastAction) meta.push(d.lastAction);
    if (d.loginAttempts !== undefined) meta.push(`Attempts: ${d.loginAttempts}`);
    if (d.nextRetryInSec) meta.push(`Retry in: ${d.nextRetryInSec}s`);
    if (d.lastCheck) meta.push(new Date(d.lastCheck).toLocaleTimeString());
    document.getElementById('meta-text').textContent = meta.join(' • ');
  });
}

document.addEventListener('DOMContentLoaded', () => {
  chrome.storage.local.get(['enabled', 'username', 'password', 'connectionStatus'], (d) => {
    document.getElementById('toggle').checked = d.enabled !== false;
    document.getElementById('username').value = d.username || '';
    document.getElementById('password').value = d.password || '';
    document.getElementById('status-text').textContent = d.connectionStatus || 'Unknown';
    setDot(d.connectionStatus || 'Unknown');
    setMeta();
  });

  // Save
  document.getElementById('save').addEventListener('click', () => {
    const enabled = document.getElementById('toggle').checked;
    const username = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value;
    chrome.storage.local.set({ enabled, username, password }, () => {
      window.close();
    });
  });

  // Toggle enable
  document.getElementById('toggle').addEventListener('change', (e) => {
    chrome.storage.local.set({ enabled: e.target.checked });
  });

  // Manual login
  document.getElementById('manual-login').addEventListener('click', () => {
    chrome.runtime.sendMessage({ action: 'manualLogin' }, () => window.close());
  });

  // Test Now (forces a check)
  document.getElementById('test').addEventListener('click', () => {
    chrome.runtime.sendMessage({ action: 'testNow' });
  });

  // Open portal (helpful for first-time creds or debugging)
  document.getElementById('open-portal').addEventListener('click', () => {
    chrome.tabs.create({ url: 'http://www.gstatic.com/generate_204', active: true });
  });

  // Reveal password
  document.getElementById('reveal').addEventListener('click', (e) => {
    const pwd = document.getElementById('password');
    const isPwd = pwd.type === 'password';
    pwd.type = isPwd ? 'text' : 'password';
    e.target.textContent = isPwd ? 'Hide' : 'Show';
  });

  // Live updates from background
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.connectionStatus) {
      const v = changes.connectionStatus.newValue;
      document.getElementById('status-text').textContent = v;
      setDot(v);
    }
    if (changes.lastCheck || changes.loginAttempts || changes.nextRetryInSec || changes.lastAction) {
      setMeta();
    }
  });

  // ======================
  // Info modal toggle
  // ======================
  const infoBtn = document.getElementById('info-btn');
  const infoModal = document.getElementById('info-modal');
  const closeBtn = infoModal.querySelector('.close');

  infoBtn.addEventListener('click', () => {
    infoModal.style.display = (infoModal.style.display === 'block') ? 'none' : 'block';
  });

  closeBtn.addEventListener('click', () => {
    infoModal.style.display = 'none';
  });
});
