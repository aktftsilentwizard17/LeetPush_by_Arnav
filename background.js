// LeetPush Background Service Worker
// Receives accepted submission events, prompts for marking, pushes to GitHub

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "ACCEPTED_SUBMISSION") {
    handleAcceptedSubmission(message.data, sender.tab);
  }
  if (message.type === "PUSH_WITH_MARKING") {
    pushToGitHub(message.data).then(sendResponse);
    return true; // async
  }
  if (message.type === "GET_SETTINGS") {
    chrome.storage.sync.get(["githubToken", "githubRepo", "githubUsername"], sendResponse);
    return true;
  }
});

// ─── Step 1: Open marking popup when a submission is accepted ─────────────

async function handleAcceptedSubmission(submissionData, tab) {
  const settings = await getSettings();
  if (!settings.githubToken || !settings.githubRepo) {
    chrome.notifications.create({
      type: "basic",
      iconUrl: "icons/icon48.png",
      title: "LeetPush — Setup Required",
      message: "Open LeetPush settings to add your GitHub token and repo.",
    });
    return;
  }

  // Store pending submission, open marking popup
  await chrome.storage.session.set({ pendingSubmission: submissionData });

  // Show notification
  chrome.notifications.create("lp_accepted_" + Date.now(), {
    type: "basic",
    iconUrl: "icons/icon48.png",
    title: `✅ Accepted: ${submissionData.title || submissionData.slug}`,
    message: "Click the LeetPush icon to tag & push to GitHub.",
    requireInteraction: true,
  });
}

// ─── Step 2: Push to GitHub ───────────────────────────────────────────────

async function pushToGitHub(data) {
  const settings = await getSettings();
  const { githubToken, githubRepo, githubUsername } = settings;

  if (!githubToken || !githubRepo) {
    return { success: false, error: "GitHub credentials not configured." };
  }

  const {
    slug,
    number,
    title,
    difficulty,
    tags = [],
    code,
    lang,
    runtime,
    memory,
    submittedAt,
    marking,      // "easy" | "medium" | "hard" | "revisit" | "favorite"
    notes,
    category,     // user-defined category
  } = data;

  const ext = languageExtension(lang);
  const folder = buildFolderPath(difficulty, marking, category, slug);
  const fileName = `${number ? number + "_" : ""}${slug}.${ext}`;
  const filePath = `${folder}/${fileName}`;

  // Build file content with rich header comment
  const fileContent = buildFileContent({
    title, number, slug, difficulty, tags, lang,
    runtime, memory, submittedAt, marking, notes, category, code,
  });

  // Also write/update README index
  const readmePath = `${folder}/README.md`;
  const readmeContent = buildReadme({ title, number, slug, difficulty, tags, marking, notes, submittedAt });

  try {
    // Push solution file
    const pushResult = await createOrUpdateFile(
      githubToken, githubRepo,
      filePath,
      fileContent,
      `[LeetPush] ${number ? "#" + number + " " : ""}${title} (${difficulty}) — ${marking || "solved"}`
    );

    // Push/update README for this folder
    await createOrUpdateFile(
      githubToken, githubRepo,
      readmePath,
      readmeContent,
      `[LeetPush] Update README for ${slug}`
    );

    // Update master index
    await updateMasterIndex(githubToken, githubRepo, {
      number, title, slug, difficulty, tags, marking, category, lang, submittedAt, filePath
    });

    return { success: true, url: pushResult.url };
  } catch (err) {
    console.error("[LeetPush] Push failed:", err);
    return { success: false, error: err.message };
  }
}

// ─── GitHub API helpers ───────────────────────────────────────────────────

async function createOrUpdateFile(token, repo, path, content, message) {
  const base64 = btoa(unescape(encodeURIComponent(content)));
  const apiUrl = `https://api.github.com/repos/${repo}/contents/${path}`;

  // Check if file exists (to get SHA for update)
  let sha = null;
  try {
    const res = await fetch(apiUrl, {
      headers: { Authorization: `token ${token}`, Accept: "application/vnd.github.v3+json" },
    });
    if (res.ok) {
      const existing = await res.json();
      sha = existing.sha;
    }
  } catch (_) {}

  const body = { message, content: base64 };
  if (sha) body.sha = sha;

  const res = await fetch(apiUrl, {
    method: "PUT",
    headers: {
      Authorization: `token ${token}`,
      Accept: "application/vnd.github.v3+json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.message || `GitHub API error ${res.status}`);
  }

  const result = await res.json();
  return { url: result.content?.html_url };
}

async function updateMasterIndex(token, repo, entry) {
  const indexPath = "LEETPUSH_INDEX.json";
  const apiUrl = `https://api.github.com/repos/${repo}/contents/${indexPath}`;

  let existingData = [];
  let sha = null;

  try {
    const res = await fetch(apiUrl, {
      headers: { Authorization: `token ${token}`, Accept: "application/vnd.github.v3+json" },
    });
    if (res.ok) {
      const file = await res.json();
      sha = file.sha;
      const decoded = decodeURIComponent(escape(atob(file.content.replace(/\n/g, ""))));
      existingData = JSON.parse(decoded);
    }
  } catch (_) {}

  // Remove old entry for same slug, add new
  existingData = existingData.filter((e) => e.slug !== entry.slug);
  existingData.push({ ...entry, indexedAt: new Date().toISOString() });
  existingData.sort((a, b) => (parseInt(a.number) || 0) - (parseInt(b.number) || 0));

  await createOrUpdateFile(token, repo, indexPath, JSON.stringify(existingData, null, 2),
    `[LeetPush] Update index — ${entry.slug}`);
}

// ─── Content builders ─────────────────────────────────────────────────────

function buildFolderPath(difficulty, marking, category, slug) {
  const parts = ["LeetCode"];
  if (category) parts.push(sanitize(category));
  else if (marking === "revisit") parts.push("Revisit");
  else if (marking === "favorite") parts.push("Favorites");
  else parts.push(difficulty || "Unknown");
  return parts.join("/");
}

function buildFileContent({ title, number, slug, difficulty, tags, lang,
  runtime, memory, submittedAt, marking, notes, code }) {
  const commentStyle = getCommentStyle(lang);
  const header = [
    `${commentStyle.start} Problem: ${number ? "#" + number + " " : ""}${title}`,
    `${commentStyle.line} Difficulty: ${difficulty}`,
    `${commentStyle.line} Tags: ${tags.join(", ") || "N/A"}`,
    `${commentStyle.line} Marking: ${marking || "solved"}`,
    `${commentStyle.line} Runtime: ${runtime || "N/A"} | Memory: ${memory || "N/A"}`,
    `${commentStyle.line} Submitted: ${submittedAt}`,
    `${commentStyle.line} URL: https://leetcode.com/problems/${slug}/`,
    notes ? `${commentStyle.line} Notes: ${notes}` : null,
    `${commentStyle.end}`,
    "",
    code || "// Code not captured. Paste here.",
  ].filter(Boolean).join("\n");

  return header;
}

function buildReadme({ title, number, slug, difficulty, tags, marking, notes, submittedAt }) {
  return `# ${number ? "#" + number + " " : ""}${title}

**Difficulty:** ${difficulty}  
**Tags:** ${tags.map(t => `\`${t}\``).join(", ") || "N/A"}  
**Marking:** ${markingBadge(marking)}  
**Submitted:** ${submittedAt}  
**LeetCode:** [View Problem](https://leetcode.com/problems/${slug}/)

${notes ? `## Notes\n\n${notes}` : ""}
`;
}

function markingBadge(marking) {
  const map = {
    easy: "🟢 Easy",
    medium: "🟡 Medium",
    hard: "🔴 Hard",
    revisit: "🔁 Revisit",
    favorite: "⭐ Favorite",
  };
  return map[marking] || "✅ Solved";
}

function getCommentStyle(lang = "") {
  const l = lang.toLowerCase();
  if (["python", "python3", "ruby"].some(x => l.includes(x)))
    return { start: "#", line: "#", end: "#" };
  if (l.includes("swift") || l.includes("kotlin"))
    return { start: "//", line: "//", end: "//" };
  // C, C++, Java, JavaScript, TypeScript, Go, Rust, etc.
  return { start: "/*", line: " *", end: " */" };
}

function languageExtension(lang = "") {
  const l = lang.toLowerCase();
  const map = {
    python: "py", python3: "py", java: "java", javascript: "js",
    typescript: "ts", "c++": "cpp", c: "c", "c#": "cs",
    go: "go", rust: "rs", kotlin: "kt", swift: "swift",
    ruby: "rb", scala: "scala", php: "php", dart: "dart",
    r: "r", bash: "sh",
  };
  for (const [key, ext] of Object.entries(map)) {
    if (l.includes(key)) return ext;
  }
  return "txt";
}

function sanitize(str) {
  return str.replace(/[^a-zA-Z0-9_\- ]/g, "").replace(/\s+/g, "_");
}

// ─── Settings helper ──────────────────────────────────────────────────────

function getSettings() {
  return new Promise((resolve) =>
    chrome.storage.sync.get(["githubToken", "githubRepo", "githubUsername"], resolve)
  );
}
