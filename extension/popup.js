const LEETCODE_TOTALS = {
  easy: 946,
  medium: 2061,
  hard: 937
};

const USERNAME_FIELD_ID = "leetcodeUsername";
const API_DOCS_URL = "https://alfaarghya.github.io/alfa-leetcode-api/";
const MASKED_PAT = "••••••••";

function sanitizeValue(value) {
  if (value === undefined || value === null) return "";
  const normalized = String(value).trim();
  if (normalized.toLowerCase() === "undefined" || normalized.toLowerCase() === "null") {
    return "";
  }
  return normalized;
}

function setStatus(text) {
  const statusEl = document.getElementById("statusText");
  if (statusEl) statusEl.textContent = text;
}

function setGithubStatus(text) {
  const statusEl = document.getElementById("githubStatusText");
  if (statusEl) statusEl.textContent = text;
}

async function send(message) {
  return chrome.runtime.sendMessage(message);
}

function extractStats(payload) {
  const solved = payload?.solved || payload || {};
  const easy = Number(solved.easySolved ?? solved.easy ?? solved.Easy ?? 0);
  const medium = Number(solved.mediumSolved ?? solved.medium ?? solved.Medium ?? 0);
  const hard = Number(solved.hardSolved ?? solved.hard ?? solved.Hard ?? 0);
  const total = easy + medium + hard;
  const totalQuestions = LEETCODE_TOTALS.easy + LEETCODE_TOTALS.medium + LEETCODE_TOTALS.hard;
  const ratio = totalQuestions > 0 ? (total / totalQuestions) * 100 : 0;
  return { easy, medium, hard, total, ratio };
}

function renderRing(stats) {
  const { easy, medium, hard, total } = stats;
  const ring = document.getElementById("ring");
  const full = Math.max(total, 1);
  const easyDeg = (easy / full) * 360;
  const mediumDeg = (medium / full) * 360;
  const hardDeg = Math.max(0, 360 - easyDeg - mediumDeg);
  ring.style.background = `conic-gradient(
    #2dd4bf 0deg ${easyDeg}deg,
    #fbbf24 ${easyDeg}deg ${easyDeg + mediumDeg}deg,
    #f87171 ${easyDeg + mediumDeg}deg ${easyDeg + mediumDeg + hardDeg}deg
  )`;
}

function renderStats(state) {
  const stats = extractStats(state.leetcodeStats || state.stats || {});
  document.getElementById("easyCount").textContent = `${stats.easy}/${LEETCODE_TOTALS.easy}`;
  document.getElementById("mediumCount").textContent = `${stats.medium}/${LEETCODE_TOTALS.medium}`;
  document.getElementById("hardCount").textContent = `${stats.hard}/${LEETCODE_TOTALS.hard}`;
  document.getElementById("acceptanceValue").innerHTML = `${stats.ratio.toFixed(2)}<span>%</span>`;
  document.getElementById("submissionCount").textContent = `${stats.total} solved`;
  renderRing(stats);
}

function readGithubForm() {
  const patInput = sanitizeValue(document.getElementById("githubPat")?.value);
  return {
    repoUrl: sanitizeValue(document.getElementById("githubRepoUrl")?.value),
    pat: patInput && patInput !== MASKED_PAT ? patInput : "",
    branch: sanitizeValue(document.getElementById("repoBranch")?.value) || "main"
  };
}

async function refresh() {
  const response = await send({ type: "getState" });
  if (!response.ok) return;

  const state = response.state;
  renderStats(state);

  const usernameField = document.getElementById(USERNAME_FIELD_ID);
  if (document.activeElement !== usernameField) {
    usernameField.value = sanitizeValue(state.settings.leetcodeUsername);
  }

  const repoUrlField = document.getElementById("githubRepoUrl");
  if (repoUrlField && document.activeElement !== repoUrlField) {
    repoUrlField.value = sanitizeValue(state.github?.repoUrl);
  }

  const patField = document.getElementById("githubPat");
  if (patField && document.activeElement !== patField) {
    patField.value = "";
    patField.placeholder = state.github?.connectedAt ? "PAT saved (leave blank to keep)" : "ghp_...";
  }

  const repoBranchField = document.getElementById("repoBranch");
  if (repoBranchField && document.activeElement !== repoBranchField) {
    repoBranchField.value = sanitizeValue(state.github?.branch) || "main";
  }

  if (state.github?.lastSyncError) {
    setGithubStatus(state.github.lastSyncError);
  } else if (state.github?.connectedAt) {
    const when = state.github.lastSyncAt
      ? `Last synced ${new Date(state.github.lastSyncAt).toLocaleString()}`
      : "GitHub connected";
    setGithubStatus(when);
  }
}

function setConnectButtonBusy(isBusy) {
  const connectButton = document.getElementById("connectLeetcode");
  if (!connectButton) return;
  connectButton.disabled = isBusy;
  connectButton.textContent = isBusy ? "Connecting..." : "Connect LeetCode";
}

function setGithubConnectBusy(isBusy) {
  const button = document.getElementById("connectGithub");
  if (!button) return;
  button.disabled = isBusy;
  button.textContent = isBusy ? "Connecting..." : "Connect GitHub";
}

async function connectLeetcodeFlow() {
  const usernameField = document.getElementById(USERNAME_FIELD_ID);
  const leetcodeUsername = sanitizeValue(usernameField?.value);
  if (!leetcodeUsername) {
    setStatus("Enter username first.");
    return;
  }

  setConnectButtonBusy(true);
  setStatus("Saving username...");
  const saveResponse = await send({ type: "saveSettings", settings: { leetcodeUsername } });
  if (!saveResponse?.ok) {
    setStatus(saveResponse?.error || "Unable to save username.");
    setConnectButtonBusy(false);
    return;
  }

  setStatus("Syncing solved counts...");
  const syncResponse = await send({ type: "syncLeetcodeStats" });
  if (syncResponse?.ok) {
    setStatus("LeetCode connected. Stats updated.");
    await refresh();
    await chrome.tabs.create({ url: `https://leetcode.com/${encodeURIComponent(leetcodeUsername)}/` });
    setConnectButtonBusy(false);
    return;
  }

  setStatus(syncResponse?.error || "Unable to sync LeetCode stats.");
  await refresh();
  setConnectButtonBusy(false);
}

async function connectGithubFlow() {
  const settings = readGithubForm();
  if (!settings.repoUrl) {
    throw new Error("Enter your GitHub repo URL");
  }

  setGithubConnectBusy(true);
  setGithubStatus("Verifying repo and token...");
  const response = await send({ type: "connectGithub", settings });
  if (!response?.ok) {
    throw new Error(response?.error || "GitHub connect failed");
  }
  setGithubStatus("GitHub connected. Accepted submissions will auto-sync.");
  await refresh();
  setGithubConnectBusy(false);
}

async function syncPendingGithubFlow() {
  const settings = readGithubForm();
  await send({ type: "saveGithubSettings", settings });
  setGithubStatus("Syncing pending submissions...");
  const response = await send({ type: "syncPendingGithub" });
  if (!response?.ok) {
    throw new Error(response?.error || "Unable to sync pending submissions");
  }
  setGithubStatus("Pending submissions synced.");
}

const connectButton = document.getElementById("connectLeetcode");
if (connectButton) {
  connectButton.addEventListener("click", () => {
    connectLeetcodeFlow().catch((error) => {
      setStatus(error?.message || "Unexpected error while connecting.");
      setConnectButtonBusy(false);
    });
  });
}

const apiDocsButton = document.getElementById("openApiDocs");
if (apiDocsButton) {
  apiDocsButton.addEventListener("click", async () => {
    await chrome.tabs.create({ url: API_DOCS_URL });
  });
}

const connectGithubButton = document.getElementById("connectGithub");
if (connectGithubButton) {
  connectGithubButton.addEventListener("click", () => {
    connectGithubFlow().catch((error) => {
      setGithubStatus(error?.message || "GitHub connect failed.");
      setGithubConnectBusy(false);
    });
  });
}

const syncGithubNowButton = document.getElementById("syncGithubNow");
if (syncGithubNowButton) {
  syncGithubNowButton.addEventListener("click", () => {
    syncPendingGithubFlow()
      .then(() => refresh())
      .catch((error) => setGithubStatus(error?.message || "Manual GitHub sync failed."));
  });
}

refresh().catch(() => setStatus("Unable to load extension state."));
setInterval(() => {
  refresh().catch(() => {});
}, 5000);
