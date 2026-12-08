((root) => {
  const STORAGE_KEYS = {
    API_BASE_URL: 'apiBaseUrl',
    RAG_API_KEY: 'ragApiKey'
  };

  const DEFAULT_MAX_CHUNK_BYTES = 10 * 1024 * 1024;
  const MAX_SINGLE_POST_BYTES = 15 * 1024 * 1024;
  const AUTH_CHECK_TIMEOUT_MS = 15000;

  function normalizeApiBaseUrl(rawUrl) {
    const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!trimmed) {
      throw new Error('API Base URL is required.');
    }

    let url;
    try {
      url = new URL(trimmed);
    } catch {
      throw new Error('Enter a valid http:// or https:// API Base URL.');
    }

    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error('API Base URL must use https:// (or http:// for localhost/127.0.0.1).');
    }
    const isLocalhost = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol === 'http:' && !isLocalhost) {
      throw new Error('Remote API Base URLs must use https:// (http:// is only allowed for localhost or 127.0.0.1).');
    }
    if (url.username || url.password) {
      throw new Error('API Base URL must not include embedded credentials.');
    }
    if (url.search || url.hash) {
      throw new Error('API Base URL must not include query parameters or fragments.');
    }

    return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
  }

  function originPatternForUrl(apiBaseUrl) {
    const normalized = normalizeApiBaseUrl(apiBaseUrl);
    const url = new URL(normalized);
    return `${url.protocol}//${url.hostname}/*`;
  }

  async function ensureHostPermission(apiBaseUrl) {
    const pattern = originPatternForUrl(apiBaseUrl);
    if (!chrome?.permissions) {
      throw new Error('Chrome permissions API is unavailable.');
    }

    const alreadyGranted = await chrome.permissions.contains({ origins: [pattern] });
    if (alreadyGranted) {
      return true;
    }

    try {
      const granted = await chrome.permissions.request({ origins: [pattern] });
      return Boolean(granted);
    } catch (err) {
      throw new Error(
        `Cannot request host permission for ${pattern}: ${err?.message || 'unsupported origin. Use https://, http://localhost, or http://127.0.0.1.'}`
      );
    }
  }

  async function loadCloudConfig() {
    const data = await chrome.storage.local.get([
      STORAGE_KEYS.API_BASE_URL,
      STORAGE_KEYS.RAG_API_KEY
    ]);
    return {
      apiBaseUrl: typeof data[STORAGE_KEYS.API_BASE_URL] === 'string' ? data[STORAGE_KEYS.API_BASE_URL] : '',
      ragApiKey: typeof data[STORAGE_KEYS.RAG_API_KEY] === 'string' ? data[STORAGE_KEYS.RAG_API_KEY] : ''
    };
  }

  async function saveCloudConfig(rawUrl, rawApiKey) {
    const apiBaseUrl = normalizeApiBaseUrl(rawUrl);
    const ragApiKey = typeof rawApiKey === 'string' ? rawApiKey.trim() : '';

    const granted = await ensureHostPermission(apiBaseUrl);
    if (!granted) {
      throw new Error(`Host permission denied for ${originPatternForUrl(apiBaseUrl)}.`);
    }

    await chrome.storage.local.set({
      [STORAGE_KEYS.API_BASE_URL]: apiBaseUrl,
      [STORAGE_KEYS.RAG_API_KEY]: ragApiKey
    });

    return { apiBaseUrl, ragApiKey };
  }

  async function extractResponseError(response) {
    let rawText = '';
    try {
      rawText = await response.text();
    } catch {
      return response.statusText || `HTTP ${response.status}`;
    }

    if (!rawText) {
      return response.statusText || `HTTP ${response.status}`;
    }

    try {
      const parsed = JSON.parse(rawText);
      if (typeof parsed?.detail === 'string' && parsed.detail.trim()) {
        return parsed.detail.trim();
      }
      if (typeof parsed?.message === 'string' && parsed.message.trim()) {
        return parsed.message.trim();
      }
    } catch {
      // Fall back to plain response snippet when body is not JSON.
    }

    return rawText.trim().slice(0, 180);
  }

  async function testRagConnection(apiBaseUrl, ragApiKey) {
    let normalizedUrl;
    try {
      normalizedUrl = normalizeApiBaseUrl(apiBaseUrl);
    } catch (err) {
      return { ok: false, status: 0, message: err.message };
    }

    const key = typeof ragApiKey === 'string' ? ragApiKey.trim() : '';
    if (!key) {
      return { ok: false, status: 0, message: 'RAG API Key is required.' };
    }

    let granted;
    try {
      granted = await ensureHostPermission(normalizedUrl);
    } catch (err) {
      return { ok: false, status: 0, message: err.message };
    }

    if (!granted) {
      return {
        ok: false,
        status: 0,
        message: `Host permission denied for ${originPatternForUrl(normalizedUrl)}.`
      };
    }

    try {
      const fetchOptions = {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${key}`
        }
      };
      if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
        fetchOptions.signal = AbortSignal.timeout(AUTH_CHECK_TIMEOUT_MS);
      }

      const response = await fetch(`${normalizedUrl}/v1/auth/check`, fetchOptions);
      if (!response.ok) {
        const detail = await extractResponseError(response);
        if (response.status === 401 || response.status === 403) {
          return {
            ok: false,
            status: response.status,
            message: `Authentication failed (${response.status}): check your RAG API Key.`
          };
        }
        return {
          ok: false,
          status: response.status,
          message: `Connection failed (HTTP ${response.status}): ${detail}`
        };
      }

      const bodyText = await response.text();
      if (bodyText) {
        try {
          const payload = JSON.parse(bodyText);
          if (payload?.status && payload.status !== 'ok') {
            return {
              ok: false,
              status: response.status,
              message: `Unexpected auth check status: ${String(payload.status)}`
            };
          }
        } catch {
          return {
            ok: false,
            status: response.status,
            message: 'Server returned non-JSON response. Verify your API Base URL.'
          };
        }
      }

      return { ok: true, status: response.status, message: 'Connected! API key verified.' };
    } catch (err) {
      const message =
        err?.name === 'TimeoutError'
          ? 'Connection timed out. Verify your API Base URL is reachable.'
          : `Network error: ${err?.message || 'unable to reach server.'}`;
      return { ok: false, status: 0, message };
    }
  }

  function chunkPostsForUpload(posts, maxChunkBytes = DEFAULT_MAX_CHUNK_BYTES) {
    if (!Array.isArray(posts)) {
      throw new Error('Posts must be an array.');
    }
    if (!Number.isFinite(maxChunkBytes) || maxChunkBytes <= 2) {
      throw new Error('maxChunkBytes must be greater than 2 bytes.');
    }
    if (posts.length === 0) {
      return [];
    }

    const encoder = new TextEncoder();
    const chunks = [];
    let currentChunk = [];
    let currentBytes = 0;

    for (let i = 0; i < posts.length; i += 1) {
      const post = posts[i];
      const singleBytes = encoder.encode(JSON.stringify([post])).length;
      if (singleBytes > MAX_SINGLE_POST_BYTES) {
        const urnLabel = typeof post?.post_urn === 'string' ? ` (${post.post_urn})` : '';
        const sizeMiB = (singleBytes / (1024 * 1024)).toFixed(2);
        throw new Error(
          `Post at index ${i}${urnLabel} is ${sizeMiB} MiB serialized, exceeding the 15 MiB limit.`
        );
      }

      const itemBodyBytes = singleBytes - 2;
      if (currentChunk.length > 0 && currentBytes + 1 + itemBodyBytes > maxChunkBytes) {
        chunks.push(currentChunk);
        currentChunk = [];
        currentBytes = 0;
      }

      if (currentChunk.length === 0) {
        if (singleBytes > maxChunkBytes) {
          // Single post is <= 15 MiB server cap; send alone when it exceeds the target chunk threshold.
          chunks.push([post]);
        } else {
          currentChunk.push(post);
          currentBytes = singleBytes;
        }
      } else {
        currentChunk.push(post);
        currentBytes += 1 + itemBodyBytes;
      }
    }

    if (currentChunk.length > 0) {
      chunks.push(currentChunk);
    }

    return chunks;
  }

  function formatManifestSummary(totals) {
    const newCount = Number(totals?.new_count ?? 0);
    const updatedCount = Number(totals?.updated_count ?? 0);
    const skippedCount = Number(totals?.skipped_count ?? 0);
    const failedCount = Number(totals?.failed_count ?? 0);
    return `+${newCount} new · ${updatedCount} updated · ${skippedCount} skipped · ${failedCount} failed`;
  }

  async function uploadExportChunks(apiBaseUrl, ragApiKey, posts, onProgress) {
    const normalizedUrl = normalizeApiBaseUrl(apiBaseUrl);
    const key = typeof ragApiKey === 'string' ? ragApiKey.trim() : '';
    if (!key) {
      throw new Error('RAG API Key is required.');
    }
    if (!Array.isArray(posts) || posts.length === 0) {
      throw new Error('No exported posts available to upload.');
    }

    const chunks = chunkPostsForUpload(posts);
    const totals = {
      new_count: 0,
      updated_count: 0,
      skipped_count: 0,
      failed_count: 0
    };
    const manifests = [];
    let uploadedPosts = 0;

    for (let i = 0; i < chunks.length; i += 1) {
      const chunk = chunks[i];
      if (typeof onProgress === 'function') {
        onProgress({
          chunkIndex: i,
          totalChunks: chunks.length,
          chunkSize: chunk.length,
          uploadedPosts,
          totalPosts: posts.length,
          totals: { ...totals }
        });
      }

      let response;
      try {
        response = await fetch(`${normalizedUrl}/v1/exports`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${key}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(chunk)
        });
      } catch (err) {
        const prefix = chunks.length > 1 ? `Batch ${i + 1}/${chunks.length} failed` : 'Upload failed';
        const partial = i > 0 ? ` Completed so far: ${formatManifestSummary(totals)}.` : '';
        throw new Error(`${prefix}: ${err?.message || 'network error'}.${partial}`);
      }

      if (!response.ok) {
        const detail = await extractResponseError(response);
        const prefix =
          chunks.length > 1
            ? `Batch ${i + 1}/${chunks.length} failed (HTTP ${response.status})`
            : `Upload failed (HTTP ${response.status})`;
        const partial = i > 0 ? ` Completed so far: ${formatManifestSummary(totals)}.` : '';
        throw new Error(`${prefix}: ${detail}${partial}`);
      }

      let manifest;
      try {
        manifest = await response.json();
      } catch {
        throw new Error(`Batch ${i + 1}/${chunks.length} returned non-JSON response.`);
      }

      if (!manifest || typeof manifest !== 'object') {
        throw new Error(`Batch ${i + 1}/${chunks.length} returned an invalid manifest.`);
      }

      totals.new_count += Number(manifest.new_count ?? 0);
      totals.updated_count += Number(manifest.updated_count ?? 0);
      totals.skipped_count += Number(manifest.skipped_count ?? 0);
      totals.failed_count += Number(manifest.failed_count ?? 0);
      manifests.push(manifest);
      uploadedPosts += chunk.length;
    }

    return {
      ...totals,
      total_chunks: chunks.length,
      manifests,
      summary: formatManifestSummary(totals)
    };
  }

  const CloudSync = {
    STORAGE_KEYS,
    DEFAULT_MAX_CHUNK_BYTES,
    MAX_SINGLE_POST_BYTES,
    normalizeApiBaseUrl,
    originPatternForUrl,
    ensureHostPermission,
    loadCloudConfig,
    saveCloudConfig,
    testRagConnection,
    chunkPostsForUpload,
    formatManifestSummary,
    uploadExportChunks
  };

  root.CloudSync = CloudSync;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CloudSync;
  }
})(globalThis);
