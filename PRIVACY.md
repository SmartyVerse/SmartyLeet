# SmartyLeet Privacy Policy

**Effective date:** December 29, 2026
**Publisher:** SmartyVerse
**Product:** SmartyLeet Chrome extension (version 1.0.2)

SmartyLeet is a **local-first** browser extension. It has no backend server, no user accounts, no analytics and no telemetry. SmartyVerse does not collect, receive, sell or share any of your data.

This document explains exactly what SmartyLeet stores, where it goes and how you can delete it.

---

## 1. Data SmartyLeet handles

### Stored locally in your browser (`chrome.storage.local`)

| Data                                                                                                                                               | Purpose                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| **GitHub fine-grained personal access token**                                                                                                      | Authenticates GitHub REST API requests made by the background service worker. |
| **GitHub account login and selected repository** (owner, name, default branch, permissions)                                                        | Shows connection status and decides where to upload.                          |
| **Settings** (auto-sync, notifications, theme, folder structure, duplicate handling)                                                               | Remembers your preferences.                                                   |
| **Sync queue** (pending, retrying and failed jobs, including the accepted submission's source code and metadata)                                   | Survives service worker and browser restarts so uploads are not lost.         |
| **Sync history** (problem title, slug, difficulty, language, submission ID, status, timestamps, GitHub file paths, commit URLs and error messages) | Powers the dashboard, statistics and activity timeline.                       |
| **Local metadata** (schema version, last sync time, notification cooldowns)                                                                        | Keeps storage migrations and notifications working correctly.                 |

### Processed transiently (not stored by SmartyLeet)

- **LeetCode session cookies** are read by the content script on `https://leetcode.com` only to send authenticated requests to LeetCode on your behalf (for example the `csrftoken` header). They are never copied into extension storage or sent anywhere else.
- **Submission details** (source code, problem title, difficulty, topics, description excerpt) are fetched from LeetCode when you achieve an Accepted submission, then queued and uploaded to your GitHub repository.

### Never collected

- No name, email address, password or LeetCode credentials.
- No browsing history outside `https://leetcode.com`.
- No analytics, crash reports, advertising identifiers or device fingerprints.
- No data from any website other than `leetcode.com` and `api.github.com`.

---

## 2. Where data is sent

SmartyLeet makes network requests to exactly two origins, both over HTTPS:

| Destination              | What is sent                                                                                                              | Why                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `https://leetcode.com`   | Your existing LeetCode session (cookies) and requests for your own submission details                                     | Detect Accepted submissions and retrieve your exact source code and problem metadata. |
| `https://api.github.com` | Your GitHub token (in the `Authorization` header) and the files to commit: `solution.<ext>`, `README.md`, `metadata.json` | Validate the token, list/create/select your repository and upload accepted solutions. |

Nothing is sent to SmartyVerse or to any other third party. There are no remote scripts, fonts, images or trackers.

GitHub's handling of your data is governed by the [GitHub Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement). LeetCode's handling of your data is governed by its own privacy policy.

---

## 3. How the GitHub token is protected

- The token is stored **only** in `chrome.storage.local` and is accessed **only** by the background service worker.
- It is never sent to LeetCode pages or content scripts, never returned to the popup or dashboard, never included in JSON exports and never written to logs.
- Error messages are redacted before they are shown or stored, so a token cannot leak through an error string.
- The extension only accepts UI messages from its own extension pages and content reports from `leetcode.com` tabs.

> **Important:** Chrome extension storage is **not encrypted**. Anyone with access to your unlocked browser profile (or to the files in your Chrome profile on disk) can read the stored token. SmartyLeet mitigates this by design (worker-only access, redaction, no exports), but you should:
>
> - use a **fine-grained token** limited to your solutions repository with only the permissions you need (_Contents: Read and write_, plus optionally _Administration: Read and write_ if you want SmartyLeet to create the repository);
> - set an expiration date on the token;
> - **Disconnect** or **Clear data** on shared or public computers.

---

## 4. Permissions and why they are needed

| Permission                 | Use                                                                                             |
| -------------------------- | ----------------------------------------------------------------------------------------------- |
| `storage`                  | Store the data listed in section 1 locally.                                                     |
| `alarms`                   | Schedule automatic retries of queued uploads.                                                   |
| `notifications`            | Show optional desktop notifications for upload results and expired tokens.                      |
| `https://leetcode.com/*`   | Run the content scripts that detect Accepted submissions and fetch your own submission details. |
| `https://api.github.com/*` | Validate your token and commit files to your repository.                                        |

SmartyLeet does not request `tabs`, `webRequest`, `cookies`, `scripting`, `<all_urls>` or any optional permission.

---

## 5. Data retention and deletion

All data stays on your device until you delete it.

- **Disconnect GitHub** (Dashboard → GitHub → Disconnect): deletes the stored token, GitHub account details and repository selection.
- **Clear all local data** (Dashboard → Settings → Clear data → Clear everything): deletes settings, token, queue and history from `chrome.storage.local`.
- **Uninstalling the extension** removes its local storage from your browser profile.
- **Files already committed to GitHub** are not deleted by any of the above. Delete them in your repository if you want them removed.

---

## 6. Export

The **Export JSON** action downloads settings, sync history and queue metadata (without source code) to a file on your computer. Tokens are never included. You control that file once it is downloaded.

---

## 7. Children's privacy

SmartyLeet is a developer productivity tool and is not directed at children. It does not knowingly collect personal information from anyone.

---

## 8. Changes to this policy

If a future version of SmartyLeet changes how it handles data, this document will be updated in the SmartyLeet repository and the effective date above will be revised. Material changes will be noted in the release notes.

---

## 9. Contact

Questions or concerns: open an issue at <https://github.com/SmartyVerse/SmartyLeet/issues>.
