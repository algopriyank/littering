# LeetCode Insights Extension

Chrome extension focused on LeetCode productivity and visibility:
- draggable timer overlay appears only on LeetCode problem pages,
- timer auto-increments from the moment a problem is opened,
- popup shows a pie-style difficulty dashboard,
- solved stats sync from LeetCode GraphQL (with alfa API fallback),
- GitHub auto-sync for accepted submissions using repo URL + PAT.

## Features
- **Page timer:** Floating timer on `leetcode.com/problems/*`, draggable and position-persistent.
- **Submission metadata:** Accepted submissions store `timeTakenMs`, difficulty, language, and URL.
- **Difficulty dashboard:** Easy/Medium/Hard cards and ring chart in popup.
- **LeetCode connect flow:** Enter username and click `Connect LeetCode` to sync solved counts.
- **GitHub sync flow:** Paste repo SSH/HTTPS URL + Personal Access Token; accepted solutions commit automatically.

## GitHub setup (no local backend required)

1. Create a repo (example): `git@github.com:algopriyank/problems.git`
2. Create a GitHub PAT with `repo` scope:
   - https://github.com/settings/tokens
3. In extension popup:
   - **GitHub Repo:** `git@github.com:algopriyank/problems.git` (SSH or HTTPS both work)
   - **PAT:** your token (`ghp_...` or fine-grained token with repo write access)
   - **Branch:** usually `main`
4. Click **Connect GitHub**

### SSH vs PAT (important)

- The **SSH URL is only used to identify** `owner/repo`.
- Chrome extensions **cannot run `git` or use your SSH private key**.
- Commits are pushed via **GitHub REST API** using your **PAT**.

Accepted files are written to:
- `leetcode/<difficulty>/<problem-slug>.<ext>`

## Extension setup

1. Open Chrome -> `chrome://extensions` -> enable Developer Mode.
2. Click `Load unpacked` and select `extension/`.
3. Connect LeetCode username for stats.
4. Connect GitHub repo URL + PAT for auto-sync.

## Optional backend (legacy OAuth)

The `backend/` folder still exists for OAuth experiments, but the extension no longer requires it for GitHub sync.

## API source

LeetCode solved-count fallback:
- `https://alfa-leetcode-api.onrender.com/:username/solved`

## Package for release

1. Bump `version` in `extension/manifest.json`.
2. Create release zip:
   - `cd extension && zip -r ../leetcode-insights.zip .`
3. Confirm `manifest.json` is at the zip root.

## Publish on Chrome Web Store

1. Create/sign in to a Chrome Web Store developer account.
2. Open [Developer Dashboard](https://chrome.google.com/webstore/devconsole).
3. Upload `leetcode-insights.zip` as a new item/update.
4. Fill listing metadata, screenshots, support contact, and privacy fields (mention PAT stored locally).
5. Submit for review.
