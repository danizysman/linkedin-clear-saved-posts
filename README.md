# LinkedIn Saved Posts Manager

This Manifest V3 Chrome extension exports your LinkedIn saved posts to JSON, uploads them to a LinkedIn Saved RAG server, and unsaves matching posts from `https://www.linkedin.com/my-items/saved-posts/`.

By the end of this tutorial, you will install the extension, connect it to your RAG backend, export your saved posts, and unsave processed items.

## Step 1: Install the extension

Load the extension from this repository as an unpacked Chrome package.

1. Open Chrome and go to `chrome://extensions`.
2. Turn on **Developer mode** in the upper-right corner.
3. Click **Load unpacked** and select the `linkedin-chrome-ext` folder.

You will see **LinkedIn Saved Posts Unsave Automator** in your extensions list. Pin the extension icon to your Chrome toolbar for quick access.

## Step 2: Configure Cloud Sync

Configure the RAG API connection directly inside the popup. The **Cloud Sync** section expands automatically when either **API Base URL** or **RAG API Key** is missing.

1. Click the extension icon in your Chrome toolbar.
2. Under **Cloud Sync**, enter your **API Base URL**, such as `https://linkedin-rag-xyz.run.app` or `http://localhost:8080`.
3. Enter your **RAG API Key** matching `RAG_API_KEY` on your server. Click **Show** to verify the token characters, then click **Hide** to mask the input again.
4. Click **Save** and approve the Chrome host permission prompt if Chrome asks for access to your server URL.
5. Click **Test Connection**.

You should see the badge turn green with **Completed**, the status line display `Connected! API key verified.`, and the **Cloud Sync** header show `Configured`.

If you only want a local JSON export without a RAG server, collapse **Cloud Sync** and skip to Step 3.

## Step 3: Scrape and upload saved posts

Export your saved posts from LinkedIn before you unsave them.

1. Open [LinkedIn Saved Posts](https://www.linkedin.com/my-items/saved-posts/) in your active Chrome tab.
2. Open the extension popup on the **Export** tab.
3. Click **Scrape Saved Posts**.

The counter increases as the extension scrolls through lazy-loaded batches. The footer shows the collected post count and displays a warning only if duplicate posts appear during scraping. Click **Stop** at any time to end scraping early while keeping collected posts.

Once scraping stops or completes, choose what to do with the collected posts:

- Click **Download JSON** to save a local backup named `linkedin-saved-posts-YYYY-MM-DD.json`.
- Click **Upload to RAG** to send the posts to `POST /v1/exports`. The status message reports the ingestion summary (`+N new · N updated · N skipped · N failed`).
- Click **Send to Unsave** to load all collected `post_urn` values into the **Unsave** tab and switch to it automatically.

## Step 4: Unsave posts in one click

Remove queued posts from your LinkedIn saved list. The extension processes every queued target in order with a built-in randomized delay between `800 ms` and `1500 ms` per post.

1. Stay on [LinkedIn Saved Posts](https://www.linkedin.com/my-items/saved-posts/) and open the **Unsave** tab.
2. Confirm that the summary shows your queued count (`left`, `done`, `total`). If you want to load targets from disk instead, click **+ Load JSON** and choose one or more exported `.json` files.
3. Select **Dry Run (highlight matches only)** and click **Start Unsaving** to test matching without modifying LinkedIn. Matching cards receive a green outline on the page.
4. Clear **Dry Run (highlight matches only)** and click **Start Unsaving** to unsave all queued posts.

The footer displays live progress as `Unsaved X of Y` and shows the skipped count only when cards are skipped. Click **Stop** to pause after the current post, or click **Clear** and confirm **Yes, Clear All** to wipe exported posts, target URNs, and unsaved history from `chrome.storage.local`.

## Inspect logs in DevTools

Use Chrome DevTools when you need to diagnose selector changes or request errors.

- Content script logs in `content.js`: open Chrome DevTools on the `linkedin.com/my-items/saved-posts/` tab (`Cmd+Option+I` on macOS or `Ctrl+Shift+I` on Windows and Linux), select **Console**, and filter by `[LinkedIn Unsave Automator]`.
- Popup logs in `popup.js` and `cloud_sync.js`: right-click inside the open popup, select **Inspect**, and check the **Console** tab.
