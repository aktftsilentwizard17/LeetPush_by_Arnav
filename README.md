# ⚡ LeetPush — Auto-push LeetCode to GitHub

Never let an accepted solution go unpushed again. LeetPush detects your accepted LeetCode submissions, lets you tag them with a personal marking, then pushes them straight to your GitHub repo — keeping your heatmap green and your solutions organized.

---

## What it does

1. **Detects accepted submissions** automatically on leetcode.com (no manual copy-paste)
2. **Shows a quick popup** to mark the problem:
   - 🟢 Easy / 🟡 Medium / 🔴 Hard — your personal difficulty rating
   - 🔁 Revisit — problems you want to come back to
   - ⭐ Favorite — beautifully solved or insightful problems
3. **Pushes to GitHub** with:
   - Rich header comment (difficulty, tags, runtime, memory, your notes)
   - Auto-organized folder structure: `LeetCode/Category/slug.py`
   - A per-folder `README.md` for quick reference
   - A master `LEETPUSH_INDEX.json` for your dashboard to consume

---

## Setup

### Step 1 — Load the extension in Chrome

1. Open `chrome://extensions`
2. Enable **Developer mode** (top right toggle)
3. Click **Load unpacked**
4. Select this `extension/` folder

### Step 2 — Configure GitHub

1. Click the ⚡ LeetPush icon in your toolbar
2. Click ⚙ Settings
3. Paste your **GitHub Personal Access Token** (needs `repo` scope)
   - [Generate one here](https://github.com/settings/tokens/new?scopes=repo&description=LeetPush)
4. Enter your repo as `username/repo-name` (e.g. `arnavgarg/dsa-solutions`)
5. Hit **Save Settings** — it'll verify the repo live

### Step 3 — Solve problems

1. Go to leetcode.com, solve a problem, hit Submit
2. When you get **Accepted**, click the LeetPush icon
3. Choose your marking, add a category and notes
4. Hit ⚡ Push to GitHub

---

## GitHub folder structure

```
YourRepo/
├── LEETPUSH_INDEX.json          ← master index (used by dashboard)
├── LeetCode/
│   ├── Arrays/
│   │   ├── 1_two-sum.py
│   │   └── README.md
│   ├── Dynamic Programming/
│   │   ├── 5_longest-palindromic-substring.py
│   │   └── README.md
│   ├── Revisit/
│   │   └── 42_trapping-rain-water.cpp
│   └── Favorites/
│       └── 146_lru-cache.py
```

---

## Dashboard

Open `dashboard/index.html` in a browser to browse your solutions visually — filter by marking, category, difficulty, or search by problem name.

---

## Notes

- The extension works by intercepting LeetCode's internal API calls (fetch + XHR) to detect accepted results — no LeetCode account access needed
- Your GitHub token is stored in Chrome's synced storage (encrypted by Chrome)
- Pushing the same problem again updates the existing file (uses GitHub's SHA-based update)
