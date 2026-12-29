# SmartyLeet

**Automatically sync your accepted LeetCode submissions to a dedicated GitHub repository.**

SmartyLeet is a local-first Chrome extension (Manifest V3) by [SmartyVerse](https://github.com/SmartyVerse). When LeetCode confirms that **your own** submission was **Accepted**, SmartyLeet retrieves the exact source code you submitted and commits it — together with a generated `README.md` and `metadata.json` — to a GitHub repository you choose.

- No backend, no account, no telemetry, no paid APIs.
- The GitHub token never leaves the background service worker.
- Everything runs in your browser and talks only to `leetcode.com` and `api.github.com`.

Brand repository: <https://github.com/SmartyVerse/SmartyLeet>

---

## Table of contents

1. [Features](#features)
2. [How it works](#how-it-works)
3. [Tech stack](#tech-stack)
4. [Getting started](#getting-started)
5. [Install in Chrome (load unpacked)](#install-in-chrome-load-unpacked)
6. [Connect GitHub](#connect-github)
7. [Using SmartyLeet](#using-smartyleet)
8. [What gets written to your repository](#what-gets-written-to-your-repository)
9. [Supported languages](#supported-languages)
10. [Permissions explained](#permissions-explained)
11. [Privacy and security](#privacy-and-security)
12. [Troubleshooting](#troubleshooting)
13. [Disconnect, clear data and update](#disconnect-clear-data-and-update)
14. [Development](#development)
15. [Project structure](#project-structure)
16. [Testing and verification status](#testing-and-verification-status)
17. [Known limitations](#known-limitations)
18. [License](#license)

---

## Features

### Detection

- Detects **Accepted** submissions on `https://leetcode.com/*` using three complementary signals:
  1. A passive page bridge (`injected.js`, MAIN world) that observes LeetCode's own submit/check network calls.
  2. Bounded polling of the submission check endpoint after a submit is observed.
  3. A DOM fallback that looks for the Accepted result panel and recent accepted submissions.
- Every path ends in the same verification step: the submission is fetched from LeetCode and must be **Accepted**, belong to the **signed-in user**, and match the **problem slug** before anything is queued.
- Test runs, wrong answers, pending submissions and other users' submissions are never uploaded.
- A **Manual Sync** fallback in the dashboard lets you sync by submission ID, by problem slug, or by scanning the active LeetCode tab for its latest accepted submission.

### Sync engine

- Persistent queue in `chrome.storage.local` with restart recovery — queued jobs survive service worker restarts and browser restarts.
- Deduplication by LeetCode submission ID: the same submission is never uploaded twice.
- Exact source code is uploaded byte-for-byte (no formatting, trimming or rewriting).
- Empty or unavailable code is rejected (`CODE_UNAVAILABLE`) — SmartyLeet never uploads an empty solution file.
- SHA-safe updates: existing files are read first and updated with their current SHA. SmartyLeet never silently overwrites a different solution.
- Duplicate handling strategies: **Keep both** (default), **Overwrite**, or **Skip**.
- Automatic retries with exponential backoff (15 s → 30 s → 1 min → 2 min, capped at 15 min) and a maximum of **5 attempts**.
- GitHub rate-limit handling: respects `Retry-After` / `x-ratelimit-reset` (waits up to 1 hour, then retries).
- Expired or revoked tokens pause the queue and prompt you to reconnect; syncing resumes after reconnecting.
- Manual **Retry** for failed jobs from the dashboard Activity page.
- Auto-sync toggle, desktop notifications, and a full local history.

### Interface

- **Popup**: connection status, real stats, auto-sync toggle, Sync Now, recent activity and quick links.
- **Dashboard** (full tab): Overview, Problems, Activity, Languages, GitHub, Settings and About.
- Dark / light / system themes, responsive layout, accessible components, real empty states — no fake statistics or placeholder buttons.
- Export your settings, history and queue metadata as JSON (tokens and source code are never included).
- Clear all local data (with confirmation) — deletes the stored token too.

---

## How it works

```
LeetCode tab (https://leetcode.com)
  ├─ injected.js  (MAIN world, document_start)  ── observes submit/check calls, posts window messages
  └─ content.js   (isolated world, document_start)
        ├─ submission monitor: bridge events + bounded polling + DOM fallback
        ├─ verifies Accepted status, owner and slug
        └─ sends SUBMISSION_ACCEPTED (with exact code) to the background worker
                                   │
Chrome extension background (service worker) ◄──┘
  ├─ validates sender, message shape and payload
  ├─ dedupes by submission ID, persists a job in the queue
  ├─ SyncEngine: builds paths, README.md and metadata.json
  ├─ GitHubService: commits solution + README.md + metadata.json via GitHub REST API
  ├─ retries with backoff / handles rate limits and auth errors
  └─ updates history, stats, alarms and notifications
                                   │
Popup / Dashboard (React) ── chrome.runtime messaging ──► background worker
```

- The **token is stored only in `chrome.storage.local`** and is read only by the background service worker. It is never sent to content scripts, never returned to the popup or dashboard, never written to exports and never logged.
- The popup and dashboard are pure UI: they send typed, validated messages to the background worker and render the state it returns.
- All GitHub requests go to the fixed origin `https://api.github.com` over HTTPS. All LeetCode requests go to `https://leetcode.com` using the session you are already signed in to.

---

## Tech stack

| Area      | Choice                                                                                |
| --------- | ------------------------------------------------------------------------------------- |
| Language  | TypeScript (strict)                                                                   |
| UI        | React 19, Tailwind CSS v4, Lucide React                                               |
| Build     | Vite 8 (UI build + three library builds for background, content and injected scripts) |
| Extension | Chrome Manifest V3, `chrome.storage`, `chrome.alarms`, `chrome.notifications`         |
| GitHub    | GitHub REST API with a fine-grained personal access token                             |
| Tests     | Vitest, Testing Library, jsdom                                                        |
| Quality   | ESLint (flat config, typescript-eslint, react-hooks), Prettier                        |

---

## Getting started

### Requirements

- Node.js 20+ (developed and tested on Node 26)
- npm 10+
- Google Chrome 111 or newer (or any Chromium browser that supports MV3 `world: "MAIN"` content scripts)

### Commands

```bash
npm install        # install dependencies
npm run dev        # Vite dev server: UI preview only (no extension APIs)
npm run build      # production build → dist/ (load this folder in Chrome)
npm run test       # run the Vitest suite once
npm run lint       # ESLint
npm run typecheck  # tsc --noEmit
```

Additional scripts: `npm run test:watch`, `npm run test:coverage`, `npm run format`, `npm run format:check`.

> **`npm run dev` is a UI preview only.** It serves `index.html`, `popup.html` and `dashboard.html` with empty data and a local-storage settings stub. GitHub and LeetCode syncing only work in the built extension loaded from `dist/`.

---

## Install in Chrome (load unpacked)

1. Run `npm install` and `npm run build`.
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the `dist/` folder inside this project.
5. Pin **SmartyLeet** from the extensions menu for quick access.
6. Click the SmartyLeet icon to open the popup, or open the dashboard from the popup / extension details → _Extension options_.

The production build is the `dist/` folder. It contains `manifest.json`, `popup.html`, `dashboard.html`, `background.js`, `content.js`, `injected.js`, `assets/` and `icons/`.

---

## Connect GitHub

SmartyLeet uses a **fine-grained personal access token** so you can limit access to a single repository.

### 1. Create a fine-grained token

1. Open <https://github.com/settings/personal-access-tokens/new> (also linked from the GitHub page in the dashboard).
2. **Token name**: e.g. `SmartyLeet`.
3. **Expiration**: your choice (GitHub requires one; SmartyLeet will notify you when the token stops working).
4. **Repository access**:
   - _Only select repositories_ → your dedicated `SmartyLeet` repository, **or**
   - _All repositories_ if you have not created the repository yet and want SmartyLeet to create it for you.
5. **Repository permissions**:
   - **Contents: Read and write** — required to upload solutions, README and metadata.
   - **Metadata: Read-only** — added automatically by GitHub.
   - **Administration: Read and write** — _optional_, only needed if you want SmartyLeet to create the repository from the dashboard.
6. **Account permissions**: none needed.
7. Generate the token and copy it.

### 2. Connect in SmartyLeet

1. Open the dashboard → **GitHub**.
2. Paste the token into **GitHub fine-grained personal access token** and click **Connect GitHub**.
3. SmartyLeet validates the token with `GET /user` and stores it in `chrome.storage.local` (unencrypted — see [Privacy and security](#privacy-and-security)).

### 3. Choose or create the repository

- SmartyLeet lists your repositories with `SmartyLeet` sorted first. Repositories without push access are marked **Read-only** and cannot be selected. The **Writable** badge reflects your GitHub account's access; the token's _Contents: Read and write_ permission is verified when you select a repository.
- Click **Select** next to a writable repository.
- To change or refresh the token later, click **Update token** on the GitHub page — your repository selection is kept when the new token can write to it.
- Or click **Create repository** to create a new **private** repository (default name `SmartyLeet`). This requires the optional _Administration: Read and write_ permission and an explicit confirmation in the dialog. If the token lacks that permission, create the repository manually on GitHub and select it instead.
- Click **Test connection** at any time to verify the token and write access.

> **Tip:** Use a dedicated repository. SmartyLeet only creates `README.md` and `.gitignore` at the repository root when they are missing, and never touches unrelated files.

---

## Using SmartyLeet

### Automatic sync

1. Make sure GitHub is connected and a repository is selected.
2. Keep **Automatic sync** enabled (default) in the popup or Settings.
3. Solve a problem on `https://leetcode.com` and submit. When the submission is **Accepted**, SmartyLeet queues it and uploads it in the background.
4. A desktop notification confirms the upload (can be turned off in Settings).

If the popup is closed or the service worker sleeps, the queue is persisted and resumes when the worker wakes up (alarm, browser start, or next message).

### Manual sync

Dashboard → **Settings** → **Manual sync**:

- **Submission ID**: sync a specific accepted submission, e.g. `1234567890`.
- **Problem slug**: sync the latest accepted submission for a problem, e.g. `two-sum` (uses your active LeetCode tab).
- Leave both empty to scan the active LeetCode tab for its most recent accepted submission.

Manual sync follows the same verification rules as automatic sync: only your own **Accepted** submissions with retrievable code are uploaded.

### Queue, retries and failures

- Transient GitHub errors (5xx, network failures, rate limits) are retried automatically with exponential backoff, up to 5 attempts.
- After 5 failed attempts the job is marked **Failed** and is not retried automatically. Open **Activity** and click **Retry sync** to try again.
- If GitHub rejects the token (401), syncing pauses and SmartyLeet asks you to reconnect. Reconnect on the GitHub page and retry.
- Unsupported languages and empty code are reported as failures with a clear reason; nothing is uploaded.

### Settings

| Setting               | Options                            | Default       |
| --------------------- | ---------------------------------- | ------------- |
| Automatic sync        | On / Off                           | On            |
| Desktop notifications | On / Off                           | On            |
| Theme                 | System / Light / Dark              | System        |
| Folder structure      | By difficulty · By language · Flat | By difficulty |
| Duplicate handling    | Keep both · Overwrite · Skip       | Keep both     |

- **Keep both**: if a different solution already exists at the target path, SmartyLeet writes `solution-2.ext`, `solution-3.ext`, … instead of overwriting.
- **Overwrite**: replaces the existing solution file using its current SHA (README and metadata are updated too).
- **Skip**: marks the job as failed with `DUPLICATE_SKIPPED` so you can decide what to do.

If the existing file already has identical code, SmartyLeet only refreshes `README.md` and `metadata.json`.

---

## What gets written to your repository

For each synced submission SmartyLeet commits three files in the problem folder:

| File             | Content                                                                                                                           |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `solution.<ext>` | The exact accepted source code, byte-for-byte.                                                                                    |
| `README.md`      | Problem title, LeetCode link, difficulty, language, submission ID, timestamps, a plain-text excerpt of the statement, and topics. |
| `metadata.json`  | Machine-readable metadata: platform, slug, title, difficulty, language, submission ID, status, URLs, timestamps and topics.       |

Folder layouts (example problem _Two Sum_, Python):

| Setting                 | Path                              |
| ----------------------- | --------------------------------- |
| By difficulty (default) | `Easy/Two-Sum/solution.py`        |
| By language             | `Python/Easy/Two-Sum/solution.py` |
| Flat                    | `Two-Sum/solution.py`             |

When you create, select or test an **empty** repository, SmartyLeet initializes it by adding a root `README.md` and `.gitignore` if they do not exist (GitHub's blob API rejects empty repositories, so this is how write access is verified). Existing root files are never overwritten.

Every path segment is generated from a fixed allow-list or sanitized to `[A-Za-z0-9._-]`; page input is never trusted as a path.

---

## Supported languages

| Language   | Extension | Language | Extension | Language | Extension |
| ---------- | --------- | -------- | --------- | -------- | --------- |
| Python     | `.py`     | Java     | `.java`   | Kotlin   | `.kt`     |
| JavaScript | `.js`     | C++      | `.cpp`    | Swift    | `.swift`  |
| TypeScript | `.ts`     | C        | `.c`      | PHP      | `.php`    |
| C#         | `.cs`     | Go       | `.go`     | Ruby     | `.rb`     |
| Rust       | `.rs`     | Dart     | `.dart`   | SQL      | `.sql`    |

Unknown languages are rejected safely with an `UNSUPPORTED_LANGUAGE` error and nothing is uploaded.

---

## Permissions explained

SmartyLeet requests the minimum it needs. It has no access to any other website.

| Permission                 | Why it is needed                                                                                    |
| -------------------------- | --------------------------------------------------------------------------------------------------- |
| `storage`                  | Saves settings, the GitHub token, the sync queue and history locally in this browser.               |
| `alarms`                   | Wakes the background worker when a queued upload is due for an automatic retry.                     |
| `notifications`            | Shows optional desktop notifications for successful uploads, permanent failures and expired tokens. |
| `https://leetcode.com/*`   | Runs the content scripts that detect Accepted submissions and fetch your own submission details.    |
| `https://api.github.com/*` | Validates your token and commits solutions, `README.md` and `metadata.json` to your repository.     |

There is no `tabs`, `webRequest`, `cookies`, `scripting`, `<all_urls>` or optional permission. The extension CSP is `script-src 'self'; object-src 'self'` — no remote code, no `eval`, no inline scripts.

---

## Privacy and security

- **Local-first**: no SmartyVerse server, no analytics, no telemetry, no third-party requests.
- **Token handling**: the token is stored only in `chrome.storage.local` and used only by the background service worker. It is never exposed to LeetCode pages, never returned to the UI, never included in exports and never logged. Error messages are redacted so tokens cannot leak.
- **Chrome storage is not encrypted**: anyone with access to your unlocked browser profile can read stored extension data. Use a fine-grained token limited to your solutions repository, and disconnect or clear local data on shared computers.
- **Strict message validation**: the background worker only accepts UI messages from extension pages and content reports from `leetcode.com` tabs, validates every field, and never throws raw errors back to callers.
- **No HTML injection**: the UI is rendered with React; there are no `innerHTML`/`eval` sinks, and generated Markdown escapes untrusted text.
- **HTTPS only**: GitHub requests go to the fixed `https://api.github.com` origin; LeetCode requests go to `https://leetcode.com`.

See [PRIVACY.md](./PRIVACY.md) for the full data-handling description.

---

## Troubleshooting

| Problem                                                          | What to do                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **"GitHub did not accept this token"**                           | Check that the token was copied completely, has not expired, and is a fine-grained token with _Contents: Read and write_. Create a new token if needed.                                                                                                                                                                                                                                                 |
| **"The token cannot write to this repository"**                  | The token's _Contents_ permission is read-only, or the repository is archived / blocked by branch rules. On GitHub, edit the fine-grained token → _Repository permissions_ → **Contents: Read and write** for this repository (organization repositories may also require owner approval). Then on the SmartyLeet GitHub page click **Update token**, paste the token again, and select the repository. |
| **"Reconnect required" / syncing paused**                        | GitHub rejected the stored token (expired, revoked or regenerated). Go to **GitHub**, click **Reconnect GitHub**, paste a valid token. Queued jobs resume on retry or the next sync.                                                                                                                                                                                                                    |
| **Repository is read-only / cannot be selected**                 | The token lacks _Contents: Read and write_ for that repository. Update the token's repository access and permissions on GitHub, then reconnect.                                                                                                                                                                                                                                                         |
| **"Create repository" fails with a permission error**            | The token lacks _Administration: Read and write_. Create the repository manually on GitHub and select it, or grant the permission and reconnect.                                                                                                                                                                                                                                                        |
| **Submission was accepted but not synced**                       | Open the LeetCode problem page, go to **Settings → Manual sync** and enter the submission ID (or the problem slug). Make sure the submission is Accepted and belongs to your account.                                                                                                                                                                                                                   |
| **"The language … is not supported"**                            | SmartyLeet only uploads the languages listed in [Supported languages](#supported-languages). Nothing was uploaded.                                                                                                                                                                                                                                                                                      |
| **"Source code could not be retrieved"**                         | LeetCode did not return the code for that submission. Open the submission on LeetCode and use Manual Sync to fetch it again.                                                                                                                                                                                                                                                                            |
| **"LeetCode returned an error while retrieving the submission"** | Reload the LeetCode tab, make sure you are signed in, and try **Manual Sync**. If the message says LeetCode changed its page interface, install the latest SmartyLeet release — LeetCode updated its GraphQL schema.                                                                                                                                                                                    |
| **"A different solution already exists"** (`DUPLICATE_SKIPPED`)  | Duplicate handling is set to _Skip_. Change it to _Keep both_ or _Overwrite_ in Settings, then click **Retry sync** in Activity.                                                                                                                                                                                                                                                                        |
| **Uploads fail with rate-limit errors**                          | SmartyLeet waits for GitHub's reset window automatically (up to 1 hour). If the job still fails, retry later from Activity.                                                                                                                                                                                                                                                                             |
| **Nothing happens on LeetCode**                                  | Reload the LeetCode tab after installing or updating the extension. Check that you are on `https://leetcode.com` and signed in. The popup shows whether a repository is connected.                                                                                                                                                                                                                      |
| **Notifications do not appear**                                  | Check that notifications are enabled in Settings and that your OS/browser allows notifications from Chrome.                                                                                                                                                                                                                                                                                             |
| **Popup shows stale data**                                       | The popup refreshes on open and polls while visible. Click the refresh action or reopen it.                                                                                                                                                                                                                                                                                                             |

---

## Disconnect, clear data and update

- **Disconnect GitHub**: Dashboard → **GitHub** → **Disconnect** → confirm. The stored token and repository selection are deleted from `chrome.storage.local`. Your repository and its files are untouched.
- **Clear all local data**: Dashboard → **Settings** → **Clear data** → **Clear everything**. Removes settings, token, queue and history from this browser. Files already on GitHub are not deleted.
- **Export**: Dashboard → **Settings** → **Export JSON** downloads settings, history and queue metadata. Tokens and source code are never included.
- **Update**: replace the contents of `dist/` with a new build (or pull the latest source and run `npm run build`), then click **Reload** on the SmartyLeet card in `chrome://extensions`. Settings, connection and history are preserved across updates.

---

## Development

```bash
npm install
npm run dev        # UI preview at http://localhost:5173
npm run build      # production build in dist/
npm run test       # Vitest (unit, content-script, integration and UI tests)
npm run lint
npm run typecheck
```

### Build pipeline

`npm run build` runs five steps:

1. `vite build` — builds `popup.html` and `dashboard.html` (React UI) into `dist/` with `emptyOutDir: true`.
2. `vite build --config vite.background.config.ts` — builds `src/background/service-worker.ts` as `dist/background.js` (ES module).
3. `vite build --config vite.content.config.ts` — builds `src/content/content-entry.ts` as `dist/content.js` (self-contained IIFE).
4. `vite build --config vite.injected.config.ts` — builds `src/injected/index.ts` as `dist/injected.js` (self-contained IIFE, MAIN world).
5. `node scripts/copy-manifest.mjs` — copies `manifest.json` into `dist/` and fails the build if any file referenced by the manifest is missing or empty.

### Icons

The PNG icons in `public/icons/` were generated with `scripts/generate-icons.ps1` (PowerShell, no external dependencies). Re-run it if you change the logo.

---

## Project structure

```
SmartyLeet/
├─ manifest.json                 MV3 manifest (source of truth)
├─ popup.html / dashboard.html   Extension pages
├─ index.html                    Dev preview landing page
├─ public/icons/                 Generated PNG icons (16/32/48/128)
├─ scripts/
│  ├─ copy-manifest.mjs          Copies manifest + verifies dist/ files
│  └─ generate-icons.ps1         Icon generator
├─ src/
│  ├─ background/                Service worker, message handler, queue, sync engine, alarms
│  ├─ content/                   LeetCode content script: monitor, detector, extractors
│  ├─ injected/                  MAIN-world page bridge (fetch/XHR observer)
│  ├─ dashboard/                 Full-page dashboard (pages, components, routing)
│  ├─ popup/                     Popup UI
│  ├─ hooks/                     React hooks (extension state, hash route, theme)
│  ├─ services/                  GitHub, LeetCode submission, storage, notifications
│  ├─ shared/                    Constants, types, platform bridge, UI primitives, dev bridge
│  ├─ types/                     Shared TypeScript types
│  └─ utils/                     Validation, errors, retry, language, slug, metadata, time
├─ tests/
│  ├─ unit/                      Utilities, services, manifest and security invariants
│  ├─ content/                   Content-script detection and extraction
│  ├─ integration/               Background worker end-to-end against fakes
│  ├─ ui/                        Popup and dashboard tests (jsdom)
│  └─ helpers/                   Chrome mock, fake GitHub API, fake backend
├─ dist/                         Production build (load unpacked in Chrome)
├─ README.md · PRIVACY.md · LICENSE
```

---

## Testing and verification status

The automated suite covers:

- **Unit tests**: validation, errors, retry/backoff, language mapping, slug/path safety, metadata/README generation, GitHub service (against a stateful fake GitHub API), queue manager, charts, manifest and security invariants.
- **Content-script tests**: metadata extraction, code extraction, submission monitor (bridge events, polling, DOM fallback, rejection of non-Accepted / foreign submissions).
- **Integration tests**: the real `BackgroundController` + `SyncEngine` + `GitHubService` + `QueueManager` wired to an in-memory Chrome mock and a fake GitHub API — covering message validation, sender checks, token redaction, connect/list/select/create/disconnect, auto-sync, dedupe, duplicate strategies, folder structures, retries, rate limits, auth expiry and recovery, manual sync, export and clear-data.
- **UI tests**: popup and dashboard rendered in jsdom against a fake backend — empty states, navigation, GitHub connect/select/create/disconnect, settings, manual sync validation, export and clear-data confirmation.
- **Build checks**: the manifest test also inspects `dist/` after a build to confirm every referenced file exists, no test tokens or `eval` are bundled, and the dev bridge is not shipped.

**Not verified in this environment:** SmartyLeet has **not** been exercised against a live LeetCode account or a real GitHub token. LeetCode's page markup and internal endpoints can change, and GitHub's API behavior depends on your token and repository settings. The automated tests use fakes and fixtures only — no real credentials are used or stored in this repository. Before relying on it, do a quick end-to-end check with your own account: connect GitHub, submit one accepted solution on LeetCode, and confirm the commit appears in your repository.

---

## Known limitations

- **LeetCode is an external, changing target.** Detection relies on LeetCode's current page behavior and submission endpoints. If LeetCode changes them, automatic detection may stop working until the extension is updated; Manual Sync by submission ID is the fallback.
- **Only Accepted submissions are synced.** SmartyLeet cannot sync submissions that are not Accepted, and it does not upload problem statements beyond a short plain-text excerpt.
- **Supported languages only.** Languages outside the list above are rejected (nothing is uploaded).
- **Fine-grained tokens only.** Classic tokens are not accepted. Repository creation requires the optional _Administration: Read and write_ permission.
- **Unencrypted local storage.** The token is stored in `chrome.storage.local`, which is not encrypted at rest. Use a fine-grained token scoped to your solutions repository.
- **GitHub API limits.** Very large repositories or heavy usage may hit GitHub rate limits; SmartyLeet waits and retries, but a job can still fail after the maximum wait.
- **No conflict resolution UI.** If you edit a synced solution file on GitHub, SmartyLeet treats it as a different solution (Keep both / Overwrite / Skip) rather than merging.
- **Chrome 111+ required** for `world: "MAIN"` content scripts.
- **`npm run dev` is a UI preview only** — it does not run the extension background worker or content scripts.

---

## License

[MIT](./LICENSE) © 2026 SmartyVerse
