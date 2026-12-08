# LinkedIn Saved Posts Manager

This Manifest V3 Chrome extension exports your LinkedIn saved posts to JSON and automatically unsaves them from `https://www.linkedin.com/my-items/saved-posts/`. It works as a standalone browser tool and requires zero backend or cloud setup.

By default, all scraping, JSON downloads, and unsaving run locally in Chrome. If you want semantic search and AI Q&A over your exported posts, you can optionally connect the extension to a RAG backend under [Cloud Sync (Optional / Advanced)](#cloud-sync-optional--advanced).

## Install the extension

Load the extension from this repository as an unpacked Chrome package.

1. Open Chrome and go to `chrome://extensions`.
2. Turn on **Developer mode** in the upper-right corner.
3. Click **Load unpacked** and select the `linkedin-chrome-ext` folder.

Chrome adds **LinkedIn Saved Posts Unsave Automator** to your extensions list. Pin the extension icon to your Chrome toolbar so you can open it from LinkedIn.

## Export saved posts to JSON

Scrape your saved posts into local browser storage and download them as a JSON file.

1. Open [LinkedIn Saved Posts](https://www.linkedin.com/my-items/saved-posts/) in your active Chrome tab.
2. Open the extension popup on the **Export** tab. You can collapse **Cloud Sync** when using the extension standalone.
3. Click **Scrape Saved Posts**.

The counter increases as the extension scrolls through lazy-loaded batches. The footer shows the collected post count and displays a warning only if duplicate posts appear during scraping. Click **Stop** at any time to end scraping early while keeping collected posts.

Once scraping stops or completes, choose an export action:

- Click **Download JSON** to save a local backup named `linkedin-saved-posts-YYYY-MM-DD.json`.
- Click **Send to Unsave** to load all collected `post_urn` values into the **Unsave** tab and switch to it automatically.

## Automatically unsave posts

Remove queued posts from your LinkedIn saved list. The extension processes every queued target in order with a built-in randomized delay between `800 ms` and `1500 ms` per post.

1. Stay on [LinkedIn Saved Posts](https://www.linkedin.com/my-items/saved-posts/) and open the **Unsave** tab.
2. Confirm that the summary shows your queued count (`left`, `done`, `total`). If you want to load targets from disk instead of **Send to Unsave**, click **+ Load JSON** and choose one or more exported `.json` files.
3. Select **Dry Run (highlight matches only)** and click **Start Unsaving** to test matching without modifying LinkedIn. Matching cards receive a green outline on the page.
4. Clear **Dry Run (highlight matches only)** and click **Start Unsaving** to unsave all queued posts.

The footer displays live progress as `Unsaved X of Y` and shows the skipped count only when cards are skipped. Click **Stop** to pause after the current post, or click **Clear** and confirm **Yes, Clear All** to wipe exported posts, target URNs, and unsaved history from `chrome.storage.local`.

## Cloud Sync (Optional / Advanced)

**Cloud Sync** and **Upload to RAG** are optional features for users who want semantic search and AI Q&A over their saved posts. Follow the [LinkedIn Saved Posts RAG setup guide](https://github.com/danizysman/linkedin-rag-posts#readme) to deploy or run the backend first.

Once your RAG server is running, connect the extension:

1. Open the extension popup on the **Export** tab and expand **Cloud Sync**.
2. Enter your **API Base URL**, such as `https://<your-service>.run.app` or `http://localhost:8080`.
3. Enter your **RAG API Key** matching `RAG_API_KEY` on your server. Click **Show** to verify the token characters, then click **Hide** to mask the input again.
4. Click **Save** and approve the Chrome host permission prompt for your server URL.
5. Click **Test Connection**.

The badge turns green with **Completed**, the status line displays `Connected! API key verified.`, and the **Cloud Sync** header shows `Configured`. After running **Scrape Saved Posts**, click **Upload to RAG** to send your posts to `POST /v1/exports` and view the ingestion summary (`+N new · N updated · N skipped · N failed`).

## Privacy & Security

- **Local-only by default.** Scraping, JSON downloads, and unsaving run inside your active Chrome session. Collected posts (`exportedPosts`), queued targets (`targetUrns`), and unsaved history (`unsavedUrns`) stay in `chrome.storage.local` on your machine.
- **No tracking or third-party analytics.** The extension contains zero telemetry, ads, or external SDKs. It injects `content.js` only on `https://www.linkedin.com/my-items/saved-posts/*`.
- **Optional self-hosted Cloud Sync.** Data leaves your browser only when you configure **Cloud Sync** and click **Test Connection** or **Upload to RAG**. Remote API URLs require `https://`; plaintext `http://` is restricted to `localhost` and `127.0.0.1` for local development.
- **On-demand permissions and local credentials.** Chrome asks for host permission only for the server origin you save (`optional_host_permissions`). Your `ragApiKey` Bearer token is stored in `chrome.storage.local` and sent only to your configured `apiBaseUrl`.

## Inspect logs in DevTools

Use Chrome DevTools when you need to diagnose selector changes or request errors.

- Content script logs in `content.js`. Open Chrome DevTools on the `linkedin.com/my-items/saved-posts/` tab (`Cmd+Option+I` on macOS or `Ctrl+Shift+I` on Windows and Linux), select **Console**, and filter by `[LinkedIn Unsave Automator]`.
- Popup logs in `popup.js` and `cloud_sync.js`. Right-click inside the open popup, select **Inspect**, and check the **Console** tab.
