# Contributing to LinkedIn Saved Posts Manager

Thank you for helping improve this extension. Follow the setup and verification steps below before opening a pull request.

## Local development setup

1. Install Node.js 20 or newer (used for syntax checks and unit tests).
2. Load the extension in Chrome:
   1. Open `chrome://extensions` and enable **Developer mode**.
   2. Click **Load unpacked** and select this repository folder.
   3. Click the reload icon on the extension card after editing files.

## Running checks and tests

Run syntax checks and the Node unit test suite before committing:

```bash
node --check content.js
node --check popup.js
node --check cloud_sync.js
node --test tests/cloud_sync.test.js
```

## Pull request expectations

- Keep pull requests focused on one change.
- Follow strict Manifest V3 least privilege: do not broaden `host_permissions` or add `innerHTML` / `eval` sinks with scraped LinkedIn DOM data.
- Enforce `https://` for all non-localhost Cloud Sync endpoints.
- Add or update unit tests in `tests/` when changing `cloud_sync.js` behavior.
- Never commit `.DS_Store`, personal LinkedIn JSON exports, or real `RAG_API_KEY` tokens.

## Reporting security issues

If you find a security vulnerability, open a private GitHub security advisory or contact the maintainer directly before disclosing it publicly.
