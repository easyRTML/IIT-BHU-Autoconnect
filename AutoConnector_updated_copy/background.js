// --- CONFIG ---
const captivePortalIdentifier = 'fgtauth';
const triggerUrl = 'http://www.gstatic.com/generate_204';
const checkUrl = 'http://clients3.google.com/generate_204';
const MAX_LOGIN_ATTEMPTS = 3;
const BASE_RETRY_SECONDS = 6;      // base backoff step
const POLL_SECONDS = 5;            // continuous check

// --- STATE ---
let isEnabled = true;
let isLoginSequenceActive = false;
let loginAttempts = 0;
let loginTabId = null;

// --- INIT ---
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(['enabled'], (d) => {
    if (d.enabled === undefined) chrome.storage.local.set({ enabled: true });
  });
});
chrome.runtime.onStartup.addListener(() => {
  chrome.storage.local.get(['enabled'], (d) => { isEnabled = d.enabled !== false; });
});

// single continuous alarm
chrome.alarms.create('continuousCheck', {
  delayInMinutes: POLL_SECONDS / 60,
  periodInMinutes: POLL_SECONDS / 60,
});

// --- UTILS ---
async function fetchWithTimeout(url, ms = 4000, opts = {}) {
  const c = new AbortController();
  const id = setTimeout(() => c.abort(), ms);
  try {
    const res = await fetch(url, { method: 'HEAD', cache: 'no-cache', signal: c.signal, ...opts });
    return res;
  } catch (e) {
    return null;
  } finally {
    clearTimeout(id);
  }
}

async function isOnline() {
  const res = await fetchWithTimeout(checkUrl, 4000);
  return !!res && res.status === 204;
}

function setStatusUI(online) {
  chrome.storage.local.set({ connectionStatus: online ? 'Online' : 'Offline', lastCheck: Date.now() });
  chrome.action.setBadgeText({ text: online ? 'ON' : 'OFF' });
  chrome.action.setBadgeBackgroundColor({ color: online ? '#2ecc71' : '#e74c3c' });
}

// --- CORE LOOP ---
async function handleConnectionCheck() {
  if (!isEnabled) return;
  const online = await isOnline();

  setStatusUI(online);

  if (online) {
    if (isLoginSequenceActive) {
      notify('Auto-Login Successful', 'You are back online.');
      resetLoginSequence();
    }
    return;
  }
  // offline
  if (!isLoginSequenceActive) startLoginSequence();
}

// --- LOGIN SEQUENCE ---
function startLoginSequence() {
  if (isLoginSequenceActive) return;
  isLoginSequenceActive = true;
  loginAttempts = 0;
  chrome.storage.local.set({ lastAction: 'Start login sequence', loginAttempts });
  executeLoginAttempt();
}

function scheduleRetry() {
  const delay = Math.min(BASE_RETRY_SECONDS * Math.pow(2, loginAttempts - 1), 60); // capped at 60s
  chrome.alarms.create('retryLogin', { delayInMinutes: delay / 60 });
  chrome.storage.local.set({ nextRetryInSec: delay });
}

function executeLoginAttempt() {
  if (!isLoginSequenceActive) return;
  loginAttempts++;
  chrome.storage.local.set({ loginAttempts, lastAction: `Attempt #${loginAttempts}` });

  if (loginAttempts > MAX_LOGIN_ATTEMPTS) {
    notify('Auto-Login Failed', `Tried ${MAX_LOGIN_ATTEMPTS} times. Will keep monitoring.`);
    resetLoginSequence();
    return;
  }

  // reuse/create a single background tab
  if (loginTabId !== null) {
    try { chrome.tabs.update(loginTabId, { url: triggerUrl, active: false }); }
    catch { loginTabId = null; }
  }

  if (loginTabId === null) {
    chrome.tabs.create({ url: triggerUrl, active: false }, (tab) => {
      if (!tab) {
        resetLoginSequence();
        return;
      }
      loginTabId = tab.id;
    });
  }
  scheduleRetry();
}

function resetLoginSequence() {
  isLoginSequenceActive = false;
  loginAttempts = 0;
  chrome.alarms.clear('retryLogin');
  chrome.storage.local.set({ loginAttempts, nextRetryInSec: 0, lastAction: 'Idle' });
  if (loginTabId !== null) {
    chrome.tabs.remove(loginTabId).catch(() => {});
    loginTabId = null;
  }
}

function notify(title, message) {
  chrome.notifications.create({
    type: 'basic', iconUrl: 'icon48.png', title, message, priority: 2
  });
}

// --- EVENTS ---
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'continuousCheck') {
    await handleConnectionCheck();
  } else if (alarm.name === 'retryLogin') {
    const online = await isOnline();
    setStatusUI(online);
    if (online) {
      if (isLoginSequenceActive) {
        notify('Auto-Login Successful', 'You are back online.');
        resetLoginSequence();
      }
      return;
    }
    if (isLoginSequenceActive) executeLoginAttempt();
  }
});

// trigger sequence on main_frame network errors
chrome.webRequest.onErrorOccurred.addListener(
  (details) => {
    if (details.type === 'main_frame' && isEnabled && !isLoginSequenceActive) startLoginSequence();
  },
  { urls: ['<all_urls>'] }
);

// auto-fill on portal page load
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete' || !tab.url) return;
  if (tab.url.includes(captivePortalIdentifier)) {
    chrome.storage.local.get(['username', 'password'], (data) => {
      chrome.scripting.executeScript({
        target: { tabId },
        func: (u, p) => {
          const user = document.getElementById('ft_un');
          const pass = document.getElementById('ft_pd');
          const btn  = document.querySelector("input[type='submit'],button[type='submit']");
          if (user && pass) { user.value = u; pass.value = p || ''; }
          if (btn) btn.click();
        },
        args: [data.username || '', data.password || '']
      }).then(() => {
        setTimeout(() => {
          // after submit, we re-check; tab can be closed safely
          chrome.tabs.remove(tabId).catch(() => {});
        }, 2000);
      });
    });
  }
});

// keep tabId accurate if closed
chrome.tabs.onRemoved.addListener((tid) => {
  if (tid === loginTabId) loginTabId = null;
});

// react to popup toggles & manual actions
chrome.storage.onChanged.addListener((changes) => {
  if (changes.enabled) isEnabled = changes.enabled.newValue !== false;
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.action === 'manualLogin') {
    startLoginSequence();
    sendResponse({ ok: true });
  } else if (msg.action === 'testNow') {
    handleConnectionCheck().then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false }));
  }
  return true; // async
});

// initial badge
(async () => {
  const online = await isOnline();
  setStatusUI(online);
})();
