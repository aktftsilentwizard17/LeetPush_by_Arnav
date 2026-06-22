// LeetPush Popup Script

document.addEventListener("DOMContentLoaded", async () => {

  // ─── View switching ──────────────────────────────────────────────────────

  function showView(id) {
    document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
    document.getElementById(id).classList.add("active");
  }

  document.getElementById("openSettings").addEventListener("click", () => {
    loadSettings();
    showView("view-settings");
  });

  document.getElementById("back-btn").addEventListener("click", () => {
    showView("view-main");
    loadMainView();
  });

  // ─── Settings ────────────────────────────────────────────────────────────

  function loadSettings() {
    chrome.runtime.sendMessage({ type: "GET_SETTINGS" }, (res) => {
      if (!res) return;
      document.getElementById("gh-token").value    = res.githubToken    || "";
      document.getElementById("gh-repo").value     = res.githubRepo     || "";
      document.getElementById("gh-username").value = res.githubUsername || "";
    });
  }

  document.getElementById("save-settings").addEventListener("click", async () => {
    const token    = document.getElementById("gh-token").value.trim();
    const repo     = document.getElementById("gh-repo").value.trim();
    const username = document.getElementById("gh-username").value.trim();

    if (!token || !repo) {
      showStatus("settings-status", "error", "Token and repository are required.");
      return;
    }

    const statusEl = document.getElementById("repo-status");
    statusEl.textContent = "Verifying repo…";
    statusEl.className = "repo-status";

    // Verify token + repo
    try {
      const res = await fetch(`https://api.github.com/repos/${repo}`, {
        headers: { Authorization: `token ${token}`, Accept: "application/vnd.github.v3+json" }
      });
      if (!res.ok) throw new Error("Repo not found or no access.");
      statusEl.textContent = "✓ Repo verified";
      statusEl.className = "repo-status ok";
    } catch (e) {
      statusEl.textContent = "✗ " + e.message;
      statusEl.className = "repo-status err";
      return;
    }

    chrome.storage.sync.set({ githubToken: token, githubRepo: repo, githubUsername: username }, () => {
      showStatus("settings-status", "success", "Settings saved!");
    });
  });

  // ─── Main view ───────────────────────────────────────────────────────────

  let pendingSubmission = null;
  let selectedMarking = null;

  async function loadMainView() {
    const { pendingSubmission: ps } = await chrome.storage.session.get("pendingSubmission");
    pendingSubmission = ps;

    if (!pendingSubmission) {
      document.getElementById("no-submission").style.display = "block";
      document.getElementById("submission-form").style.display = "none";
      loadRecentPushes();
      return;
    }

    document.getElementById("no-submission").style.display = "none";
    document.getElementById("submission-form").style.display = "block";
    populateForm(pendingSubmission);
    loadRecentPushes();
  }

  function populateForm(data) {
    const { number, title, slug, difficulty, tags = [], lang } = data;

    document.getElementById("prob-number").textContent = number ? `#${number}` : "";
    document.getElementById("prob-title").textContent  = title || slug || "Unknown Problem";

    const diffBadge = document.getElementById("prob-diff-badge");
    diffBadge.textContent  = difficulty || "Unknown";
    diffBadge.className    = `badge badge-${difficulty || "Unknown"}`;

    const langTag = document.getElementById("prob-lang");
    langTag.textContent = lang || "";
    langTag.style.display = lang ? "inline-block" : "none";

    const tagsRow = document.getElementById("prob-tags-row");
    tagsRow.innerHTML = tags.slice(0, 4)
      .map(t => `<span class="tag">${t}</span>`)
      .join("");

    // Pre-select marking based on LeetCode difficulty if none chosen
    selectedMarking = null;
    document.querySelectorAll(".mark-btn").forEach(b => b.classList.remove("selected"));
  }

  // ─── Marking selection ───────────────────────────────────────────────────

  document.querySelectorAll(".mark-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".mark-btn").forEach(b => b.classList.remove("selected"));
      btn.classList.add("selected");
      selectedMarking = btn.dataset.mark;
    });
  });

  // ─── Push ────────────────────────────────────────────────────────────────

  document.getElementById("push-btn").addEventListener("click", async () => {
    if (!pendingSubmission) return;

    const marking  = selectedMarking || "solved";
    const category = document.getElementById("category-input").value.trim();
    const notes    = document.getElementById("notes-input").value.trim();

    const pushBtn = document.getElementById("push-btn");
    pushBtn.disabled = true;
    showStatus("status-msg", "loading", "Pushing to GitHub…");

    const result = await chrome.runtime.sendMessage({
      type: "PUSH_WITH_MARKING",
      data: { ...pendingSubmission, marking, category, notes },
    });

    if (result?.success) {
      showStatus("status-msg", "success",
        `✓ Pushed! ${result.url ? `<a href="${result.url}" target="_blank">View on GitHub ↗</a>` : ""}`
      );
      // Clear pending
      await chrome.storage.session.remove("pendingSubmission");
      pendingSubmission = null;

      // Save to recent
      saveToRecent({ ...pendingSubmission, marking, category, notes });

      setTimeout(() => {
        document.getElementById("submission-form").style.display = "none";
        document.getElementById("no-submission").style.display = "block";
        loadRecentPushes();
      }, 2500);
    } else {
      showStatus("status-msg", "error", "✗ Push failed: " + (result?.error || "Unknown error"));
      pushBtn.disabled = false;
    }
  });

  // ─── Recent pushes ───────────────────────────────────────────────────────

  function saveToRecent(entry) {
    chrome.storage.local.get("recentPushes", ({ recentPushes = [] }) => {
      recentPushes.unshift({
        title: entry.title || entry.slug,
        number: entry.number,
        marking: entry.marking,
        pushedAt: new Date().toISOString(),
      });
      chrome.storage.local.set({ recentPushes: recentPushes.slice(0, 10) });
    });
  }

  function loadRecentPushes() {
    chrome.storage.local.get("recentPushes", ({ recentPushes = [] }) => {
      const section = document.getElementById("recent-section");
      const list    = document.getElementById("recent-items");

      if (!recentPushes.length) { section.style.display = "none"; return; }
      section.style.display = "block";

      const markingIcon = { easy: "🟢", medium: "🟡", hard: "🔴", revisit: "🔁", favorite: "⭐", solved: "✅" };

      list.innerHTML = recentPushes.slice(0, 5).map(r => `
        <div class="recent-item">
          <div class="r-title">${r.number ? "#" + r.number + " " : ""}${r.title}</div>
          <div class="r-mark">${markingIcon[r.marking] || "✅"} ${r.marking}</div>
        </div>
      `).join("");
    });
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────

  function showStatus(id, type, html) {
    const el = document.getElementById(id);
    el.innerHTML = html;
    el.className = `status ${type}`;
  }

  // ─── Init ─────────────────────────────────────────────────────────────────

  loadMainView();
});
