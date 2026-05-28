(function injectPageBridge() {
  const script = document.createElement("script");
  script.src = chrome.runtime.getURL("page-bridge.js");
  script.onload = () => script.remove();
  (document.head || document.documentElement).appendChild(script);
})();

let elapsedStartMs = Date.now();
let activeSlug = null;
let timerIntervalId = null;
let overlayEl = null;

function currentSlug() {
  const match = window.location.pathname.match(/\/problems\/([^/]+)/);
  return match ? match[1] : null;
}

function detectDifficulty() {
  const candidates = Array.from(document.querySelectorAll("div, span, p"))
    .map((el) => (el.textContent || "").trim())
    .filter(Boolean);
  for (const value of candidates) {
    if (value === "Easy") return "easy";
    if (value === "Medium") return "medium";
    if (value === "Hard") return "hard";
  }

  const text = document.body.innerText || "";
  if (/\bEasy\b/.test(text)) return "easy";
  if (/\bMedium\b/.test(text)) return "medium";
  if (/\bHard\b/.test(text)) return "hard";
  return "unknown";
}

function detectTitle() {
  const h1 = document.querySelector("div.text-title-large a, h1 a, h1");
  if (h1?.textContent) {
    return h1.textContent.trim();
  }
  return document.title.replace(" - LeetCode", "").trim();
}

function detectQuestionId() {
  const title = detectTitle();
  const match = title.match(/^(\d+)\./);
  return match ? match[1] : "";
}

function formatMs(ms) {
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60)
    .toString()
    .padStart(2, "0");
  const seconds = (total % 60).toString().padStart(2, "0");

  if (hours > 0) {
    return `${hours.toString().padStart(2, "0")}:${minutes}:${seconds}`;
  }

  return `${minutes}:${seconds}`;
}

function elapsedMs() {
  return Date.now() - elapsedStartMs;
}

async function getOverlayPosition() {
  const data = await chrome.storage.local.get(["overlayPosition"]);
  return data.overlayPosition || { top: 16, left: 16 };
}

async function setOverlayPosition(position) {
  await chrome.storage.local.set({ overlayPosition: position });
}

function clampPosition(position, el) {
  const width = el?.offsetWidth || 128;
  const height = el?.offsetHeight || 44;
  const left = Math.min(Math.max(8, Number(position.left) || 16), Math.max(8, window.innerWidth - width - 8));
  const top = Math.min(Math.max(8, Number(position.top) || 16), Math.max(8, window.innerHeight - height - 8));
  return { top, left };
}

function updateTimerText() {
  if (!overlayEl) return;
  const value = overlayEl.shadowRoot?.querySelector(".value");
  if (value) {
    value.textContent = formatMs(elapsedMs());
  }
}

async function persistElementPosition(el) {
  const position = clampPosition({ top: el.offsetTop, left: el.offsetLeft }, el);
  el.style.top = `${position.top}px`;
  el.style.left = `${position.left}px`;
  await setOverlayPosition(position);
}

function removeTimerOverlay() {
  if (timerIntervalId) {
    clearInterval(timerIntervalId);
    timerIntervalId = null;
  }
  overlayEl?.remove();
  overlayEl = null;
}

function startProblemTimer(slug) {
  if (!slug || activeSlug === slug) return;
  activeSlug = slug;
  elapsedStartMs = Date.now();
  updateTimerText();
  chrome.runtime.sendMessage({ type: "problemPageLoaded", slug });
}

function ensureTimerInterval() {
  if (!timerIntervalId) {
    timerIntervalId = setInterval(updateTimerText, 1000);
  }
}

async function applyStoredPosition(el) {
  const position = clampPosition(await getOverlayPosition(), el);
  el.style.top = `${position.top}px`;
  el.style.left = `${position.left}px`;
}

function createDraggableTimerOverlay() {
  if (overlayEl) return overlayEl;

  const host = document.createElement("div");
  host.id = "leetcode-sync-floating-timer";
  host.style.position = "fixed";
  host.style.top = "16px";
  host.style.left = "16px";
  host.style.zIndex = "2147483647";
  host.style.userSelect = "none";
  host.style.touchAction = "none";

  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      .timer {
        align-items: center;
        background: #17181d;
        border: 1px solid rgba(255, 255, 255, 0.12);
        border-radius: 8px;
        box-shadow: 0 14px 34px rgba(0, 0, 0, 0.28);
        color: #f8fafc;
        cursor: grab;
        display: inline-flex;
        gap: 8px;
        font-family: Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
        min-width: 112px;
        padding: 9px 12px;
      }
      .timer:active {
        cursor: grabbing;
      }
      .dot {
        background: #f59e0b;
        border-radius: 999px;
        height: 8px;
        width: 8px;
      }
      .value {
        font-size: 18px;
        font-variant-numeric: tabular-nums;
        font-weight: 750;
        letter-spacing: 0;
      }
      .label {
        color: #a8b0bd;
        font-size: 11px;
        font-weight: 650;
        text-transform: uppercase;
      }
    </style>
    <div class="timer" title="Drag to move the LeetCode timer">
      <span class="dot"></span>
      <span class="value">00:00</span>
      <span class="label">Timer</span>
    </div>
  `;

  let dragging = false;
  let offsetX = 0;
  let offsetY = 0;

  host.addEventListener("pointerdown", (event) => {
    dragging = true;
    host.setPointerCapture(event.pointerId);
    offsetX = event.clientX - host.offsetLeft;
    offsetY = event.clientY - host.offsetTop;
  });

  host.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    const position = clampPosition(
      {
        left: event.clientX - offsetX,
        top: event.clientY - offsetY
      },
      host
    );
    host.style.left = `${position.left}px`;
    host.style.top = `${position.top}px`;
  });

  host.addEventListener("pointerup", async (event) => {
    if (!dragging) return;
    dragging = false;
    host.releasePointerCapture(event.pointerId);
    await persistElementPosition(host);
  });

  window.addEventListener("resize", () => {
    if (overlayEl) {
      persistElementPosition(overlayEl);
    }
  });

  overlayEl = host;
  document.documentElement.appendChild(host);
  applyStoredPosition(host);
  ensureTimerInterval();
  updateTimerText();

  return host;
}

function syncTimerForCurrentPage() {
  const slug = currentSlug();
  if (!slug) {
    activeSlug = null;
    removeTimerOverlay();
    return;
  }

  createDraggableTimerOverlay();
  startProblemTimer(slug);
}

function watchRouteChanges() {
  const notify = () => {
    window.setTimeout(syncTimerForCurrentPage, 0);
  };

  const originalPushState = history.pushState;
  const originalReplaceState = history.replaceState;

  history.pushState = function patchedPushState(...args) {
    const result = originalPushState.apply(this, args);
    notify();
    return result;
  };

  history.replaceState = function patchedReplaceState(...args) {
    const result = originalReplaceState.apply(this, args);
    notify();
    return result;
  };

  window.addEventListener("popstate", notify);
}

window.addEventListener("message", async (event) => {
  if (event.source !== window || !event.data || event.data.source !== "leetcode-bridge") {
    return;
  }

  if (event.data.type === "leetcode-submission-accepted") {
    const slug = currentSlug();
    const payload = {
      title: detectTitle(),
      questionId: detectQuestionId(),
      slug,
      difficulty: detectDifficulty(),
      language: event.data.language || "unknown",
      code: event.data.code || "",
      url: window.location.href,
      acceptedAt: Date.now(),
      timeTakenMs: elapsedMs(),
      idempotencyKey: `${slug}:${event.data.language}:${event.data.submissionId || Date.now()}`
    };

    await chrome.runtime.sendMessage({ type: "acceptedSubmission", payload });
  }
});

(function initAutoStart() {
  watchRouteChanges();
  syncTimerForCurrentPage();
})();
