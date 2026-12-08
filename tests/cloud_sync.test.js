const test = require('node:test');
const assert = require('node:assert/strict');

const CloudSync = require('../cloud_sync.js');

test('normalizeApiBaseUrl accepts https and localhost/127.0.0.1 http only', () => {
  assert.equal(
    CloudSync.normalizeApiBaseUrl('https://rag.example.run.app/'),
    'https://rag.example.run.app'
  );
  assert.equal(
    CloudSync.normalizeApiBaseUrl('http://localhost:8080/'),
    'http://localhost:8080'
  );
  assert.equal(
    CloudSync.normalizeApiBaseUrl('http://127.0.0.1:8080'),
    'http://127.0.0.1:8080'
  );

  assert.throws(
    () => CloudSync.normalizeApiBaseUrl('http://rag.example.com'),
    /must use https:\/\//i
  );
  assert.throws(
    () => CloudSync.normalizeApiBaseUrl('http://192.168.1.50:8080'),
    /must use https:\/\//i
  );
  assert.throws(
    () => CloudSync.normalizeApiBaseUrl('https://user:pass@rag.example.com'),
    /embedded credentials/i
  );
  assert.throws(
    () => CloudSync.normalizeApiBaseUrl('https://rag.example.com?foo=bar'),
    /query parameters or fragments/i
  );
  assert.throws(
    () => CloudSync.normalizeApiBaseUrl('ftp://rag.example.com'),
    /must use https:\/\//i
  );
});

test('originPatternForUrl strips ports and paths for Chrome match patterns', () => {
  assert.equal(
    CloudSync.originPatternForUrl('http://localhost:8080/api'),
    'http://localhost/*'
  );
  assert.equal(
    CloudSync.originPatternForUrl('https://rag.example.run.app/v1'),
    'https://rag.example.run.app/*'
  );
});

test('chunkPostsForUpload splits exports above maxChunkBytes and validates single-post limit', () => {
  const posts = [
    { post_urn: 'urn:li:activity:1', post_text: 'a'.repeat(40) },
    { post_urn: 'urn:li:activity:2', post_text: 'b'.repeat(40) },
    { post_urn: 'urn:li:activity:3', post_text: 'c'.repeat(40) }
  ];

  const chunks = CloudSync.chunkPostsForUpload(posts, 140);
  assert.equal(chunks.length, 3);
  assert.deepEqual(chunks.flat(), posts);

  const oversized = [{ post_urn: 'urn:li:activity:99', post_text: 'x'.repeat(16 * 1024 * 1024) }];
  assert.throws(() => CloudSync.chunkPostsForUpload(oversized), /exceeding the 15 MiB limit/);
});

test('formatManifestSummary formats ingestion counters', () => {
  assert.equal(
    CloudSync.formatManifestSummary({
      new_count: 10,
      updated_count: 2,
      skipped_count: 5,
      failed_count: 1
    }),
    '+10 new · 2 updated · 5 skipped · 1 failed'
  );
});

test('testRagConnection fails closed on remote http URLs before requesting permissions', async () => {
  const result = await CloudSync.testRagConnection('http://insecure.example.com', 'secret');
  assert.equal(result.ok, false);
  assert.match(result.message, /must use https:\/\//i);
});

test('uploadExportChunks sends Bearer auth and aggregates chunk manifests', async () => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, opts) => {
    calls.push({ url, opts });
    const idx = calls.length;
    return {
      ok: true,
      status: 200,
      async json() {
        return { new_count: idx, updated_count: 1, skipped_count: 2, failed_count: 0 };
      }
    };
  };

  try {
    const result = await CloudSync.uploadExportChunks(
      'https://rag.example.run.app',
      'token-123',
      [{ post_urn: 'urn:li:activity:1', post_text: 'hello' }]
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://rag.example.run.app/v1/exports');
    assert.equal(calls[0].opts.headers.Authorization, 'Bearer token-123');
    assert.equal(result.summary, '+1 new · 1 updated · 2 skipped · 0 failed');
  } finally {
    global.fetch = originalFetch;
  }
});
