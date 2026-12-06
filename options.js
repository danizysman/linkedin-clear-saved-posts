const elements = {
  form: document.getElementById('cloudSyncForm'),
  apiBaseUrl: document.getElementById('apiBaseUrl'),
  ragApiKey: document.getElementById('ragApiKey'),
  toggleKeyBtn: document.getElementById('toggleKeyBtn'),
  saveBtn: document.getElementById('saveBtn'),
  testConnectionBtn: document.getElementById('testConnectionBtn'),
  connectionStatus: document.getElementById('connectionStatus'),
  statusBadge: document.getElementById('statusBadge')
};

let isBusy = false;

function setBadge(state) {
  elements.statusBadge.className = 'badge';
  switch (state) {
    case 'running':
      elements.statusBadge.classList.add('badge-running');
      elements.statusBadge.textContent = 'Working';
      break;
    case 'success':
      elements.statusBadge.classList.add('badge-completed');
      elements.statusBadge.textContent = 'Ready';
      break;
    case 'warn':
      elements.statusBadge.classList.add('badge-stopped');
      elements.statusBadge.textContent = 'Partial';
      break;
    case 'error':
      elements.statusBadge.classList.add('badge-error');
      elements.statusBadge.textContent = 'Error';
      break;
    default:
      elements.statusBadge.classList.add('badge-idle');
      elements.statusBadge.textContent = 'Idle';
  }
}

function setConnectionStatus(tone, message) {
  elements.connectionStatus.className = 'connection-status';
  if (tone) {
    elements.connectionStatus.classList.add(`status-${tone}`);
  }
  elements.connectionStatus.textContent = message || '';
}

function setBusy(busy) {
  isBusy = Boolean(busy);
  elements.saveBtn.disabled = isBusy;
  elements.testConnectionBtn.disabled = isBusy;
}

function clearFieldInvalid(inputEl) {
  inputEl.removeAttribute('aria-invalid');
}

async function loadSavedSettings() {
  const { apiBaseUrl, ragApiKey } = await CloudSync.loadCloudConfig();
  elements.apiBaseUrl.value = apiBaseUrl;
  elements.ragApiKey.value = ragApiKey;
  clearFieldInvalid(elements.apiBaseUrl);
  clearFieldInvalid(elements.ragApiKey);

  if (apiBaseUrl && ragApiKey) {
    setBadge('success');
  } else if (apiBaseUrl) {
    setBadge('warn');
  } else {
    setBadge('idle');
  }
}

async function handleSave(event) {
  event.preventDefault();
  if (isBusy) return;

  clearFieldInvalid(elements.apiBaseUrl);
  clearFieldInvalid(elements.ragApiKey);

  setBusy(true);
  setBadge('running');
  setConnectionStatus('info', 'Saving settings and checking host permission...');

  try {
    const saved = await CloudSync.saveCloudConfig(
      elements.apiBaseUrl.value,
      elements.ragApiKey.value
    );
    elements.apiBaseUrl.value = saved.apiBaseUrl;
    elements.ragApiKey.value = saved.ragApiKey;

    if (saved.ragApiKey) {
      setBadge('success');
      setConnectionStatus('success', 'Settings saved.');
    } else {
      setBadge('warn');
      setConnectionStatus(
        'warn',
        'API Base URL saved. Add your RAG API Key before testing or uploading.'
      );
    }
  } catch (err) {
    setBadge('error');
    setConnectionStatus('error', err?.message || 'Failed to save settings.');
    elements.apiBaseUrl.setAttribute('aria-invalid', 'true');
    elements.apiBaseUrl.focus();
  } finally {
    setBusy(false);
  }
}

async function handleTestConnection() {
  if (isBusy) return;

  clearFieldInvalid(elements.apiBaseUrl);
  clearFieldInvalid(elements.ragApiKey);

  setBusy(true);
  setBadge('running');
  setConnectionStatus('info', 'Testing connection...');

  try {
    const result = await CloudSync.testRagConnection(
      elements.apiBaseUrl.value,
      elements.ragApiKey.value
    );

    if (result.ok) {
      try {
        elements.apiBaseUrl.value = CloudSync.normalizeApiBaseUrl(elements.apiBaseUrl.value);
      } catch {
        // Keep user input untouched if normalization unexpectedly fails.
      }
      setBadge('success');
      setConnectionStatus('success', result.message);
      return;
    }

    setBadge('error');
    setConnectionStatus('error', result.message);
    let urlValid = true;
    try {
      CloudSync.normalizeApiBaseUrl(elements.apiBaseUrl.value);
    } catch {
      urlValid = false;
    }
    if (!urlValid) {
      elements.apiBaseUrl.setAttribute('aria-invalid', 'true');
      elements.apiBaseUrl.focus();
    } else if (!elements.ragApiKey.value.trim() || result.status === 401 || result.status === 403) {
      elements.ragApiKey.setAttribute('aria-invalid', 'true');
      elements.ragApiKey.focus();
    }
  } finally {
    setBusy(false);
  }
}

function handleToggleKeyVisibility() {
  const isMasked = elements.ragApiKey.type === 'password';
  elements.ragApiKey.type = isMasked ? 'text' : 'password';
  elements.toggleKeyBtn.setAttribute('aria-pressed', String(isMasked));
  elements.toggleKeyBtn.setAttribute(
    'aria-label',
    isMasked ? 'Hide RAG API Key' : 'Show RAG API Key'
  );
  elements.toggleKeyBtn.textContent = isMasked ? 'Hide' : 'Show';
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  if (
    changes[CloudSync.STORAGE_KEYS.API_BASE_URL] ||
    changes[CloudSync.STORAGE_KEYS.RAG_API_KEY]
  ) {
    loadSavedSettings();
  }
});

document.addEventListener('DOMContentLoaded', async () => {
  await loadSavedSettings();

  elements.form.addEventListener('submit', handleSave);
  elements.testConnectionBtn.addEventListener('click', handleTestConnection);
  elements.toggleKeyBtn.addEventListener('click', handleToggleKeyVisibility);
  elements.apiBaseUrl.addEventListener('input', () => clearFieldInvalid(elements.apiBaseUrl));
  elements.ragApiKey.addEventListener('input', () => clearFieldInvalid(elements.ragApiKey));
});
