const STORAGE_KEYS = {
  TARGET_URNS: 'targetUrns',
  UNSAVED_URNS: 'unsavedUrns',
  EXPORTED_POSTS: 'exportedPosts',
  SETTINGS: 'settings',
  ACTIVE_TAB: 'activeTab'
};

const DEFAULT_SETTINGS = {
  dryRun: false
};

const elements = {
  tabExportBtn: document.getElementById('tabExportBtn'),
  tabUnsaveBtn: document.getElementById('tabUnsaveBtn'),
  exportPanel: document.getElementById('exportPanel'),
  unsavePanel: document.getElementById('unsavePanel'),
  exportBtn: document.getElementById('exportBtn'),
  exportStopBtn: document.getElementById('exportStopBtn'),
  downloadJsonBtn: document.getElementById('downloadJsonBtn'),
  useExportedBtn: document.getElementById('useExportedBtn'),
  uploadRagBtn: document.getElementById('uploadRagBtn'),
  cloudSyncDetails: document.getElementById('cloudSyncDetails'),
  cloudConfigState: document.getElementById('cloudConfigState'),
  cloudSyncForm: document.getElementById('cloudSyncForm'),
  apiBaseUrl: document.getElementById('apiBaseUrl'),
  ragApiKey: document.getElementById('ragApiKey'),
  toggleKeyBtn: document.getElementById('toggleKeyBtn'),
  saveCloudBtn: document.getElementById('saveCloudBtn'),
  testCloudBtn: document.getElementById('testCloudBtn'),
  exportedCount: document.getElementById('exportedCount'),
  jsonFiles: document.getElementById('jsonFiles'),
  targetCount: document.getElementById('targetCount'),
  historyCount: document.getElementById('historyCount'),
  remainingCount: document.getElementById('remainingCount'),
  dryRun: document.getElementById('dryRun'),
  startBtn: document.getElementById('startBtn'),
  stopBtn: document.getElementById('stopBtn'),
  clearHistoryBtn: document.getElementById('clearHistoryBtn'),
  clearWarning: document.getElementById('clearWarning'),
  confirmClearBtn: document.getElementById('confirmClearBtn'),
  cancelClearBtn: document.getElementById('cancelClearBtn'),
  exportProgressLine: document.getElementById('exportProgressLine'),
  footerExportedCount: document.getElementById('footerExportedCount'),
  footerExportedLabel: document.getElementById('footerExportedLabel'),
  duplicateWarning: document.getElementById('duplicateWarning'),
  unsaveProgressLine: document.getElementById('unsaveProgressLine'),
  unsavedCount: document.getElementById('unsavedCount'),
  unsaveTotalCount: document.getElementById('unsaveTotalCount'),
  unsaveSkippedBadge: document.getElementById('unsaveSkippedBadge'),
  skippedCount: document.getElementById('skippedCount'),
  statusBadge: document.getElementById('statusBadge'),
  statusMessage: document.getElementById('statusMessage')
};

let isRunningState = false;
let activeCloudOp = null;
let hasExportedPosts = false;
let activeTabName = 'export';
let currentExportedCount = 0;
let currentDuplicateCount = 0;
let currentRemainingCount = 0;
let lastUnsaveStats = { unsaved: 0, skipped: 0, total: 0 };

function renderFooterMetrics() {
  const isExport = activeTabName !== 'unsave';
  elements.exportProgressLine.hidden = !isExport;
  elements.unsaveProgressLine.hidden = isExport;

  elements.footerExportedCount.textContent = String(currentExportedCount);
  elements.footerExportedLabel.textContent = currentExportedCount === 1 ? 'post' : 'posts';

  const showDupWarning = isExport && currentDuplicateCount > 0;
  elements.duplicateWarning.hidden = !showDupWarning;
  if (showDupWarning) {
    const noun = currentDuplicateCount === 1 ? 'post' : 'posts';
    elements.duplicateWarning.textContent = `Warning: ${currentDuplicateCount} duplicate ${noun} skipped during scraping.`;
  } else {
    elements.duplicateWarning.textContent = '';
  }

  const totalForRun = lastUnsaveStats.total > 0 ? lastUnsaveStats.total : currentRemainingCount;
  elements.unsavedCount.textContent = String(lastUnsaveStats.unsaved);
  elements.unsaveTotalCount.textContent = String(totalForRun);

  const showSkipped = lastUnsaveStats.skipped > 0;
  elements.unsaveSkippedBadge.hidden = !showSkipped;
  elements.skippedCount.textContent = String(lastUnsaveStats.skipped);
}

function switchTab(tabName) {
  const isExport = tabName !== 'unsave';
  activeTabName = isExport ? 'export' : 'unsave';
  elements.tabExportBtn.classList.toggle('active', isExport);
  elements.tabUnsaveBtn.classList.toggle('active', !isExport);
  elements.tabExportBtn.setAttribute('aria-selected', String(isExport));
  elements.tabUnsaveBtn.setAttribute('aria-selected', String(!isExport));
  elements.exportPanel.hidden = !isExport;
  elements.unsavePanel.hidden = isExport;
  renderFooterMetrics();
  chrome.storage.local.set({ [STORAGE_KEYS.ACTIVE_TAB]: activeTabName });
}

function extractPostUrns(node, found = new Set()) {
  if (!node) return found;

  if (Array.isArray(node)) {
    for (const item of node) {
      extractPostUrns(item, found);
    }
    return found;
  }

  if (typeof node === 'object') {
    if (typeof node.post_urn === 'string' && node.post_urn.trim()) {
      found.add(node.post_urn.trim());
    }
    for (const value of Object.values(node)) {
      if (value && typeof value === 'object') {
        extractPostUrns(value, found);
      }
    }
  }

  return found;
}

function setStatusBadge(status) {
  const normalized = (status || 'idle').toLowerCase();
  elements.statusBadge.className = 'badge';
  switch (normalized) {
    case 'running':
      elements.statusBadge.classList.add('badge-running');
      elements.statusBadge.textContent = 'Running';
      break;
    case 'completed':
      elements.statusBadge.classList.add('badge-completed');
      elements.statusBadge.textContent = 'Completed';
      break;
    case 'stopped':
      elements.statusBadge.classList.add('badge-stopped');
      elements.statusBadge.textContent = 'Stopped';
      break;
    case 'warning':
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

function syncButtonStates() {
  const isBusy = isRunningState || activeCloudOp !== null;
  elements.exportBtn.disabled = isBusy;
  elements.exportStopBtn.disabled = !isRunningState;
  elements.startBtn.disabled = isBusy;
  elements.stopBtn.disabled = !isRunningState;
  elements.jsonFiles.disabled = isBusy;
  elements.clearHistoryBtn.disabled = isBusy;
  elements.downloadJsonBtn.disabled = isBusy || !hasExportedPosts;
  elements.useExportedBtn.disabled = isBusy || !hasExportedPosts;
  elements.uploadRagBtn.disabled = isBusy || !hasExportedPosts;
  elements.saveCloudBtn.disabled = isBusy;
  elements.testCloudBtn.disabled = isBusy;
}

function setRunningState(isRunning) {
  isRunningState = Boolean(isRunning);
  syncButtonStates();
}

function updateProgressUI(stats = {}, status, message, mode) {
  if (mode === 'export') {
    if (typeof stats.exported === 'number') {
      currentExportedCount = stats.exported;
      elements.exportedCount.textContent = String(currentExportedCount);
      hasExportedPosts = currentExportedCount > 0;
    }
    if (typeof stats.duplicates === 'number') {
      currentDuplicateCount = stats.duplicates;
    }
  } else if (mode === 'unsave') {
    lastUnsaveStats = {
      unsaved: Number(stats.unsaved ?? 0),
      skipped: Number(stats.skipped ?? 0),
      total: Number(stats.total ?? 0)
    };
  } else {
    if (typeof stats.exported === 'number' && stats.exported > 0) {
      currentExportedCount = stats.exported;
      elements.exportedCount.textContent = String(currentExportedCount);
      hasExportedPosts = true;
    }
    if (typeof stats.duplicates === 'number') {
      currentDuplicateCount = stats.duplicates;
    }
    if (typeof stats.unsaved === 'number' || typeof stats.skipped === 'number' || typeof stats.total === 'number') {
      lastUnsaveStats = {
        unsaved: Number(stats.unsaved ?? 0),
        skipped: Number(stats.skipped ?? 0),
        total: Number(stats.total ?? 0)
      };
    }
  }

  renderFooterMetrics();

  if (status) {
    setStatusBadge(status);
    setRunningState(status === 'running');
  } else {
    syncButtonStates();
  }

  if (message) {
    elements.statusMessage.textContent = message;
  }
}

async function refreshCounts() {
  const data = await chrome.storage.local.get([
    STORAGE_KEYS.TARGET_URNS,
    STORAGE_KEYS.UNSAVED_URNS,
    STORAGE_KEYS.EXPORTED_POSTS
  ]);

  const targetUrns = Array.isArray(data[STORAGE_KEYS.TARGET_URNS]) ? data[STORAGE_KEYS.TARGET_URNS] : [];
  const unsavedUrns = Array.isArray(data[STORAGE_KEYS.UNSAVED_URNS]) ? data[STORAGE_KEYS.UNSAVED_URNS] : [];
  const exportedPosts = Array.isArray(data[STORAGE_KEYS.EXPORTED_POSTS]) ? data[STORAGE_KEYS.EXPORTED_POSTS] : [];

  const unsavedSet = new Set(unsavedUrns);
  currentRemainingCount = targetUrns.filter((urn) => !unsavedSet.has(urn)).length;
  currentExportedCount = exportedPosts.length;

  elements.targetCount.textContent = String(targetUrns.length);
  elements.historyCount.textContent = String(unsavedUrns.length);
  elements.remainingCount.textContent = String(currentRemainingCount);
  elements.exportedCount.textContent = String(currentExportedCount);

  hasExportedPosts = currentExportedCount > 0;
  renderFooterMetrics();
  syncButtonStates();
}

async function loadSettings() {
  const data = await chrome.storage.local.get([STORAGE_KEYS.SETTINGS, STORAGE_KEYS.ACTIVE_TAB]);
  const stored = data[STORAGE_KEYS.SETTINGS] || {};
  elements.dryRun.checked = Boolean(stored.dryRun);

  switchTab(data[STORAGE_KEYS.ACTIVE_TAB] || 'export');
}

function updateCloudConfigState(apiBaseUrl, ragApiKey) {
  elements.cloudConfigState.className = 'cloud-config-state';
  if (apiBaseUrl && ragApiKey) {
    elements.cloudConfigState.classList.add('is-ready');
    elements.cloudConfigState.textContent = 'Configured';
  } else if (apiBaseUrl) {
    elements.cloudConfigState.classList.add('is-partial');
    elements.cloudConfigState.textContent = 'Key missing';
  } else {
    elements.cloudConfigState.textContent = 'Not configured';
  }
}

async function loadCloudSettings() {
  const { apiBaseUrl, ragApiKey } = await CloudSync.loadCloudConfig();
  elements.apiBaseUrl.value = apiBaseUrl;
  elements.ragApiKey.value = ragApiKey;
  elements.apiBaseUrl.removeAttribute('aria-invalid');
  elements.ragApiKey.removeAttribute('aria-invalid');
  updateCloudConfigState(apiBaseUrl, ragApiKey);
  if (!apiBaseUrl || !ragApiKey) {
    elements.cloudSyncDetails.open = true;
  }
}

function readSettingsFromUI() {
  return {
    dryRun: elements.dryRun.checked
  };
}

async function saveSettings() {
  const settings = readSettingsFromUI();
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: settings });
  return settings;
}

async function handleFileSelection(event) {
  const files = Array.from(event.target.files || []);
  if (!files.length) return;

  const urnSet = new Set();
  let parsedFiles = 0;

  for (const file of files) {
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      extractPostUrns(json, urnSet);
      parsedFiles += 1;
    } catch (err) {
      setStatusBadge('error');
      elements.statusMessage.textContent = `Failed to parse "${file.name}": ${err.message}`;
      return;
    }
  }

  const targetUrns = Array.from(urnSet);
  await chrome.storage.local.set({ [STORAGE_KEYS.TARGET_URNS]: targetUrns });
  await refreshCounts();

  setStatusBadge('idle');
  elements.statusMessage.textContent = `Loaded ${targetUrns.length} unique post URN(s) from ${parsedFiles} file(s).`;
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function syncWithContentScript() {
  try {
    const tab = await getActiveTab();
    if (!tab?.id) return;
    const response = await chrome.tabs.sendMessage(tab.id, { type: 'GET_STATUS' });
    if (response) {
      if (response.status === 'running' && response.mode) {
        switchTab(response.mode === 'export' ? 'export' : 'unsave');
      }
      updateProgressUI(response.stats, response.status, response.message, response.mode);
    }
  } catch {
    // Content script is not active on the current tab; keep default idle UI.
  }
}

async function handleExport() {
  const tab = await getActiveTab();
  if (!tab?.id) {
    setStatusBadge('error');
    elements.statusMessage.textContent = 'No active browser tab found.';
    return;
  }

  try {
    currentDuplicateCount = 0;
    renderFooterMetrics();
    setRunningState(true);
    setStatusBadge('running');
    elements.statusMessage.textContent = 'Scraping saved posts on active tab...';

    await chrome.tabs.sendMessage(tab.id, {
      type: 'START_EXPORT'
    });
  } catch {
    setRunningState(false);
    setStatusBadge('error');
    elements.statusMessage.textContent =
      'Open https://www.linkedin.com/my-items/saved-posts/ and refresh the tab.';
  }
}

async function handleDownloadJson() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.EXPORTED_POSTS);
  const exportedPosts = Array.isArray(data[STORAGE_KEYS.EXPORTED_POSTS]) ? data[STORAGE_KEYS.EXPORTED_POSTS] : [];
  if (exportedPosts.length === 0) {
    elements.statusMessage.textContent = 'No exported posts available to download.';
    return;
  }

  const dateStamp = new Date().toISOString().slice(0, 10);
  const blob = new Blob([JSON.stringify(exportedPosts, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = `linkedin-saved-posts-${dateStamp}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);

  elements.statusMessage.textContent = `Downloaded ${exportedPosts.length} post(s) as JSON.`;
}

async function handleUseExportedAsTargets() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.EXPORTED_POSTS);
  const exportedPosts = Array.isArray(data[STORAGE_KEYS.EXPORTED_POSTS]) ? data[STORAGE_KEYS.EXPORTED_POSTS] : [];
  const urns = Array.from(extractPostUrns(exportedPosts));

  if (urns.length === 0) {
    elements.statusMessage.textContent = 'No post URNs found in exported posts.';
    return;
  }

  await chrome.storage.local.set({ [STORAGE_KEYS.TARGET_URNS]: urns });
  await refreshCounts();
  switchTab('unsave');
  setStatusBadge('idle');
  elements.statusMessage.textContent = `Loaded ${urns.length} exported URN(s) as unsave targets.`;
}

async function handleSaveCloudSettings(event) {
  event.preventDefault();
  if (isRunningState || activeCloudOp !== null) return;

  elements.apiBaseUrl.removeAttribute('aria-invalid');
  elements.ragApiKey.removeAttribute('aria-invalid');
  activeCloudOp = 'save';
  syncButtonStates();
  setStatusBadge('running');
  elements.statusMessage.textContent = 'Saving Cloud Sync settings...';

  try {
    const saved = await CloudSync.saveCloudConfig(
      elements.apiBaseUrl.value,
      elements.ragApiKey.value
    );
    elements.apiBaseUrl.value = saved.apiBaseUrl;
    elements.ragApiKey.value = saved.ragApiKey;
    updateCloudConfigState(saved.apiBaseUrl, saved.ragApiKey);

    if (saved.ragApiKey) {
      setStatusBadge('completed');
      elements.statusMessage.textContent = 'Cloud Sync settings saved.';
    } else {
      setStatusBadge('idle');
      elements.statusMessage.textContent = 'API Base URL saved. Add your RAG API Key.';
    }
  } catch (err) {
    setStatusBadge('error');
    elements.statusMessage.textContent = err?.message || 'Failed to save Cloud Sync settings.';
    elements.apiBaseUrl.setAttribute('aria-invalid', 'true');
    elements.apiBaseUrl.focus();
  } finally {
    activeCloudOp = null;
    syncButtonStates();
  }
}

async function handleTestCloudConnection() {
  if (isRunningState || activeCloudOp !== null) return;

  elements.apiBaseUrl.removeAttribute('aria-invalid');
  elements.ragApiKey.removeAttribute('aria-invalid');
  activeCloudOp = 'test';
  syncButtonStates();
  setStatusBadge('running');
  elements.statusMessage.textContent = 'Testing RAG server connection...';

  try {
    const result = await CloudSync.testRagConnection(
      elements.apiBaseUrl.value,
      elements.ragApiKey.value
    );

    if (result.ok) {
      try {
        elements.apiBaseUrl.value = CloudSync.normalizeApiBaseUrl(elements.apiBaseUrl.value);
      } catch {
        // Keep input untouched if normalization unexpectedly fails.
      }
      setStatusBadge('completed');
      elements.statusMessage.textContent = result.message;
      return;
    }

    setStatusBadge('error');
    elements.statusMessage.textContent = result.message;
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
    activeCloudOp = null;
    syncButtonStates();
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

async function handleUploadToRag() {
  if (isRunningState || activeCloudOp !== null) return;

  elements.apiBaseUrl.removeAttribute('aria-invalid');
  elements.ragApiKey.removeAttribute('aria-invalid');

  let rawUrl = elements.apiBaseUrl.value;
  let rawKey = elements.ragApiKey.value;
  if (!rawUrl.trim() || !rawKey.trim()) {
    const stored = await CloudSync.loadCloudConfig();
    rawUrl = rawUrl.trim() || stored.apiBaseUrl;
    rawKey = rawKey.trim() || stored.ragApiKey;
  }

  let normalizedUrl;
  try {
    normalizedUrl = CloudSync.normalizeApiBaseUrl(rawUrl);
  } catch (err) {
    elements.cloudSyncDetails.open = true;
    elements.apiBaseUrl.setAttribute('aria-invalid', 'true');
    elements.apiBaseUrl.focus();
    setStatusBadge('error');
    elements.statusMessage.textContent = err.message;
    return;
  }

  const trimmedKey = rawKey.trim();
  if (!trimmedKey) {
    elements.cloudSyncDetails.open = true;
    elements.ragApiKey.setAttribute('aria-invalid', 'true');
    elements.ragApiKey.focus();
    setStatusBadge('error');
    elements.statusMessage.textContent = 'RAG API Key is required in Cloud Sync settings.';
    return;
  }

  activeCloudOp = 'upload';
  syncButtonStates();
  setStatusBadge('running');
  elements.statusMessage.textContent = 'Checking host permission...';

  try {
    const saved = await CloudSync.saveCloudConfig(normalizedUrl, trimmedKey);
    elements.apiBaseUrl.value = saved.apiBaseUrl;
    elements.ragApiKey.value = saved.ragApiKey;
    updateCloudConfigState(saved.apiBaseUrl, saved.ragApiKey);

    const data = await chrome.storage.local.get(STORAGE_KEYS.EXPORTED_POSTS);
    const exportedPosts = Array.isArray(data[STORAGE_KEYS.EXPORTED_POSTS])
      ? data[STORAGE_KEYS.EXPORTED_POSTS]
      : [];

    if (exportedPosts.length === 0) {
      await refreshCounts();
      setStatusBadge('error');
      elements.statusMessage.textContent = 'No exported posts available to upload.';
      return;
    }

    elements.statusMessage.textContent = `Uploading ${exportedPosts.length} post(s) to RAG...`;

    const result = await CloudSync.uploadExportChunks(
      saved.apiBaseUrl,
      saved.ragApiKey,
      exportedPosts,
      ({ chunkIndex, totalChunks, uploadedPosts, totalPosts }) => {
        if (totalChunks > 1) {
          elements.statusMessage.textContent = `Uploading batch ${chunkIndex + 1}/${totalChunks} (${uploadedPosts}/${totalPosts} posts)...`;
        }
      }
    );

    if (result.failed_count === 0) {
      setStatusBadge('completed');
    } else if (result.new_count + result.updated_count + result.skipped_count > 0) {
      setStatusBadge('warning');
    } else {
      setStatusBadge('error');
    }
    elements.statusMessage.textContent = result.summary;
  } catch (err) {
    setStatusBadge('error');
    elements.statusMessage.textContent = err?.message || 'Upload to RAG failed.';
  } finally {
    activeCloudOp = null;
    syncButtonStates();
  }
}

async function handleStart() {
  const settings = await saveSettings();
  const data = await chrome.storage.local.get([
    STORAGE_KEYS.TARGET_URNS,
    STORAGE_KEYS.UNSAVED_URNS
  ]);

  const targetUrns = Array.isArray(data[STORAGE_KEYS.TARGET_URNS]) ? data[STORAGE_KEYS.TARGET_URNS] : [];
  if (targetUrns.length === 0) {
    setStatusBadge('error');
    elements.statusMessage.textContent = 'Load a JSON file or scrape posts and click "Send to Unsave" first.';
    return;
  }

  const unsavedSet = new Set(Array.isArray(data[STORAGE_KEYS.UNSAVED_URNS]) ? data[STORAGE_KEYS.UNSAVED_URNS] : []);
  const remaining = targetUrns.filter((urn) => !unsavedSet.has(urn)).length;
  if (remaining === 0) {
    setStatusBadge('completed');
    elements.statusMessage.textContent = 'All loaded target URNs are already in your unsaved history.';
    return;
  }

  const tab = await getActiveTab();
  if (!tab?.id) {
    setStatusBadge('error');
    elements.statusMessage.textContent = 'No active browser tab found.';
    return;
  }

  try {
    lastUnsaveStats = { unsaved: 0, skipped: 0, total: remaining };
    renderFooterMetrics();
    setRunningState(true);
    setStatusBadge('running');
    elements.statusMessage.textContent = settings.dryRun
      ? 'Starting Dry Run on active LinkedIn Saved Posts tab...'
      : 'Starting Live Unsave on active LinkedIn Saved Posts tab...';

    await chrome.tabs.sendMessage(tab.id, {
      type: 'START_UNSAVE',
      config: {
        dryRun: settings.dryRun
      }
    });
  } catch {
    setRunningState(false);
    setStatusBadge('error');
    elements.statusMessage.textContent =
      'Open https://www.linkedin.com/my-items/saved-posts/ and refresh the tab.';
  }
}

async function handleStop() {
  try {
    const tab = await getActiveTab();
    if (tab?.id) {
      await chrome.tabs.sendMessage(tab.id, { type: 'STOP_AUTOMATION' });
      elements.statusMessage.textContent = 'Stopping after current step...';
    }
  } catch {
    setRunningState(false);
    setStatusBadge('stopped');
  }
}

function handleClearHistory() {
  elements.clearWarning.hidden = false;
}

function handleCancelClear() {
  elements.clearWarning.hidden = true;
}

async function handleConfirmClear() {
  await chrome.storage.local.set({
    [STORAGE_KEYS.UNSAVED_URNS]: [],
    [STORAGE_KEYS.TARGET_URNS]: [],
    [STORAGE_KEYS.EXPORTED_POSTS]: [],
    [STORAGE_KEYS.SETTINGS]: { ...DEFAULT_SETTINGS }
  });
  elements.jsonFiles.value = '';
  elements.clearWarning.hidden = true;
  await Promise.all([loadSettings(), refreshCounts()]);
  currentDuplicateCount = 0;
  lastUnsaveStats = { unsaved: 0, skipped: 0, total: 0 };
  updateProgressUI(
    { unsaved: 0, skipped: 0, exported: 0, duplicates: 0, total: 0 },
    'idle',
    'Cleared all exported posts, target URNs, and unsaved history.'
  );
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === 'PROGRESS') {
    updateProgressUI(message.stats, message.status, message.message, message.mode);
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  if (
    changes[STORAGE_KEYS.TARGET_URNS] ||
    changes[STORAGE_KEYS.UNSAVED_URNS] ||
    changes[STORAGE_KEYS.EXPORTED_POSTS]
  ) {
    refreshCounts();
  }
  if (
    changes[CloudSync.STORAGE_KEYS.API_BASE_URL] ||
    changes[CloudSync.STORAGE_KEYS.RAG_API_KEY]
  ) {
    loadCloudSettings();
  }
});

document.addEventListener('DOMContentLoaded', async () => {
  await Promise.all([loadSettings(), loadCloudSettings(), refreshCounts()]);
  await syncWithContentScript();

  elements.tabExportBtn.addEventListener('click', () => switchTab('export'));
  elements.tabUnsaveBtn.addEventListener('click', () => switchTab('unsave'));
  elements.exportBtn.addEventListener('click', handleExport);
  elements.exportStopBtn.addEventListener('click', handleStop);
  elements.downloadJsonBtn.addEventListener('click', handleDownloadJson);
  elements.useExportedBtn.addEventListener('click', handleUseExportedAsTargets);
  elements.uploadRagBtn.addEventListener('click', handleUploadToRag);
  elements.cloudSyncForm.addEventListener('submit', handleSaveCloudSettings);
  elements.testCloudBtn.addEventListener('click', handleTestCloudConnection);
  elements.toggleKeyBtn.addEventListener('click', handleToggleKeyVisibility);
  elements.apiBaseUrl.addEventListener('input', () => elements.apiBaseUrl.removeAttribute('aria-invalid'));
  elements.ragApiKey.addEventListener('input', () => elements.ragApiKey.removeAttribute('aria-invalid'));
  elements.jsonFiles.addEventListener('change', handleFileSelection);
  elements.dryRun.addEventListener('change', saveSettings);
  elements.startBtn.addEventListener('click', handleStart);
  elements.stopBtn.addEventListener('click', handleStop);
  elements.clearHistoryBtn.addEventListener('click', handleClearHistory);
  elements.confirmClearBtn.addEventListener('click', handleConfirmClear);
  elements.cancelClearBtn.addEventListener('click', handleCancelClear);
});
