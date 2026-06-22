// LeetPush Content Script
// Runs on leetcode.com/problems/* pages
// Intercepts submission results and triggers the push flow

(function () {
  "use strict";

  let lastSubmissionId = null;
  let submitButtonObserver = null;

  // ─── Intercept XHR/Fetch for submission results ───────────────────────────

  // Patch fetch to catch submission check responses
  const originalFetch = window.fetch;
  window.fetch = async function (...args) {
    const response = await originalFetch.apply(this, args);
    const url = typeof args[0] === "string" ? args[0] : args[0]?.url || "";

    // LeetCode's GraphQL endpoint handles submission checking
    if (url.includes("graphql") || url.includes("check")) {
      const cloned = response.clone();
      cloned.json().then((data) => {
        handlePotentialSubmissionResult(data, url);
      }).catch(() => {});
    }

    return response;
  };

  // Patch XMLHttpRequest too (LeetCode uses both)
  const OriginalXHR = window.XMLHttpRequest;
  function PatchedXHR() {
    const xhr = new OriginalXHR();
    const originalOpen = xhr.open.bind(xhr);
    const originalSend = xhr.send.bind(xhr);
    let requestUrl = "";

    xhr.open = function (method, url, ...rest) {
      requestUrl = url;
      return originalOpen(method, url, ...rest);
    };

    xhr.send = function (...args) {
      xhr.addEventListener("load", function () {
        if (requestUrl.includes("submissions") || requestUrl.includes("check")) {
          try {
            const data = JSON.parse(xhr.responseText);
            handlePotentialSubmissionResult(data, requestUrl);
          } catch (e) {}
        }
      });
      return originalSend(...args);
    };

    return xhr;
  }
  PatchedXHR.prototype = OriginalXHR.prototype;
  window.XMLHttpRequest = PatchedXHR;

  // ─── Handle submission result ─────────────────────────────────────────────

  function handlePotentialSubmissionResult(data, url) {
    // Handle GraphQL response wrapping
    const payload = data?.data?.submissionDetails || data?.data?.submission || data;

    // Look for accepted submission signals
    const statusMsg = (
      payload?.status_msg ||
      payload?.statusDisplay ||
      payload?.state ||
      ""
    ).toLowerCase();

    const submissionId = payload?.id || payload?.submission_id;

    if (
      (statusMsg === "accepted" || statusMsg === "finished") &&
      submissionId !== lastSubmissionId
    ) {
      lastSubmissionId = submissionId;
      onAcceptedSubmission(payload);
    }
  }

  function onAcceptedSubmission(payload) {
    // Scrape problem metadata from the page DOM
    const problemMeta = scrapeProblemMeta();
    const code = payload?.code || payload?.typedCode || scrapeEditorCode();
    const lang = payload?.lang || payload?.langName || detectLanguage();
    const runtime = payload?.status_runtime || payload?.runtimeDisplay || "";
    const memory = payload?.status_memory || payload?.memoryDisplay || "";

    const submissionData = {
      ...problemMeta,
      code,
      lang,
      runtime,
      memory,
      submittedAt: new Date().toISOString(),
      submissionId: lastSubmissionId,
    };

    // Send to background script
    chrome.runtime.sendMessage({
      type: "ACCEPTED_SUBMISSION",
      data: submissionData,
    });
  }

  // ─── DOM scrapers ─────────────────────────────────────────────────────────

  function scrapeProblemMeta() {
    // Problem slug from URL: /problems/two-sum/
    const slugMatch = window.location.pathname.match(/\/problems\/([^/]+)/);
    const slug = slugMatch ? slugMatch[1] : "";

    // Problem number and title from DOM
    const titleEl =
      document.querySelector('[data-cy="question-title"]') ||
      document.querySelector(".mr-2.text-label-1") ||
      document.querySelector("a[href*='/problems/'] .mr-2");

    const fullTitle = titleEl?.textContent?.trim() || slug;

    // Parse "123. Two Sum" format
    const titleMatch = fullTitle.match(/^(\d+)\.\s*(.+)$/);
    const number = titleMatch ? titleMatch[1] : "";
    const title = titleMatch ? titleMatch[2] : fullTitle;

    // Difficulty badge
    const diffEl =
      document.querySelector('[diff]') ||
      document.querySelector(".text-difficulty-easy, .text-difficulty-medium, .text-difficulty-hard") ||
      document.querySelector('[class*="difficulty"]');
    const difficulty = diffEl?.textContent?.trim() || "Unknown";

    // Topic tags
    const tagEls = document.querySelectorAll(
      'a[href*="/tag/"] .mr-1, [data-cy="question-tags"] a, .topic-tag__1jni'
    );
    const tags = Array.from(tagEls).map((el) => el.textContent.trim()).filter(Boolean);

    return { slug, number, title, difficulty, tags, url: window.location.href };
  }

  function scrapeEditorCode() {
    // Monaco editor lines
    const lines = document.querySelectorAll(".view-line");
    if (lines.length) {
      return Array.from(lines).map((l) => l.textContent).join("\n");
    }
    // CodeMirror fallback
    const cm = document.querySelector(".CodeMirror");
    if (cm?.CodeMirror) return cm.CodeMirror.getValue();
    return "";
  }

  function detectLanguage() {
    // Language selector button text
    const langBtn =
      document.querySelector('[data-cy="lang-select"] button') ||
      document.querySelector(".ant-select-selection-item") ||
      document.querySelector('[id*="lang"] button');
    return langBtn?.textContent?.trim() || "unknown";
  }

  // ─── Submit button observer (fallback polling trigger) ────────────────────

  function watchSubmitButton() {
    const btn = findSubmitButton();
    if (!btn || btn._lp_watched) return;
    btn._lp_watched = true;

    btn.addEventListener("click", () => {
      // Give LeetCode ~8s to process and intercept the response
      setTimeout(() => checkForResult(), 8000);
    });
  }

  function findSubmitButton() {
    return (
      document.querySelector('[data-cy="submit-code-btn"]') ||
      document.querySelector('button[class*="submit"]') ||
      Array.from(document.querySelectorAll("button")).find(
        (b) => b.textContent.trim().toLowerCase() === "submit"
      )
    );
  }

  function checkForResult() {
    // Result panel appears after submission
    const resultEl =
      document.querySelector('[data-cy="submission-result"]') ||
      document.querySelector(".text-green-s") ||
      document.querySelector('[class*="accepted"]');
    if (resultEl?.textContent?.toLowerCase().includes("accepted")) {
      const problemMeta = scrapeProblemMeta();
      const code = scrapeEditorCode();
      const lang = detectLanguage();
      chrome.runtime.sendMessage({
        type: "ACCEPTED_SUBMISSION",
        data: {
          ...problemMeta,
          code,
          lang,
          submittedAt: new Date().toISOString(),
          submissionId: Date.now().toString(),
        },
      });
    }
  }

  // ─── MutationObserver to catch dynamically injected submit buttons ─────────

  submitButtonObserver = new MutationObserver(() => watchSubmitButton());
  submitButtonObserver.observe(document.body, { childList: true, subtree: true });
  watchSubmitButton();

  console.log("[LeetPush] Content script loaded.");
})();
