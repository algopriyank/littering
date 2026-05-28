import { formatRepoUrl, parseRepoUrl, upsertRepoFile, verifyGithubAccess } from "./github-api.js";

const LEETCODE_API_BASE = "https://alfa-leetcode-api.onrender.com";
const LEETCODE_GRAPHQL_URL = "https://leetcode.com/graphql";
const DEFAULT_GITHUB_BRANCH = "main";

const DEFAULT_STATE = {
  stats: { easy: 0, medium: 0, hard: 0, solvedMap: {} },
  leetcodeStats: { easySolved: 0, mediumSolved: 0, hardSolved: 0, syncedAt: null, source: "local" },
  settings: { leetcodeUsername: "" },
  acceptedSubmissions: [],
  processedEventKeys: [],
  github: {
    repoUrl: "",
    pat: "",
    repoOwner: "",
    repoName: "",
    branch: DEFAULT_GITHUB_BRANCH,
    connectedAt: null,
    syncedKeys: [],
    lastSyncAt: null,
    lastSyncError: ""
  }
};

function sanitizeTextValue(value) {
  if (value === undefined || value === null) return "";
  const normalized = String(value).trim();
  if (normalized.toLowerCase() === "undefined" || normalized.toLowerCase() === "null") return "";
  return normalized;
}

function normalizeDifficulty(rawDifficulty) {
  const difficulty = sanitizeTextValue(rawDifficulty).toLowerCase();
  return ["easy", "medium", "hard"].includes(difficulty) ? difficulty : null;
}

function parseSolvedPayload(payload) {
  const easySolved = Number(payload?.easySolved ?? payload?.easy ?? payload?.Easy ?? 0);
  const mediumSolved = Number(payload?.mediumSolved ?? payload?.medium ?? payload?.Medium ?? 0);
  const hardSolved = Number(payload?.hardSolved ?? payload?.hard ?? payload?.Hard ?? 0);
  return {
    easySolved: Number.isFinite(easySolved) ? easySolved : 0,
    mediumSolved: Number.isFinite(mediumSolved) ? mediumSolved : 0,
    hardSolved: Number.isFinite(hardSolved) ? hardSolved : 0
  };
}

function parseGraphqlSolvedPayload(payload) {
  const buckets = payload?.data?.matchedUser?.submitStatsGlobal?.acSubmissionNum;
  if (!Array.isArray(buckets)) return null;
  let easySolved = 0;
  let mediumSolved = 0;
  let hardSolved = 0;
  for (const bucket of buckets) {
    const key = sanitizeTextValue(bucket?.difficulty).toLowerCase();
    const count = Number(bucket?.count ?? 0);
    const safeCount = Number.isFinite(count) ? count : 0;
    if (key === "easy") easySolved = safeCount;
    if (key === "medium") mediumSolved = safeCount;
    if (key === "hard") hardSolved = safeCount;
  }
  return { easySolved, mediumSolved, hardSolved };
}

function languageToExtension(language) {
  const key = sanitizeTextValue(language).toLowerCase();
  if (key.includes("cpp") || key.includes("c++")) return "cpp";
  if (key === "c") return "c";
  if (key.includes("java")) return "java";
  if (key.includes("python")) return "py";
  if (key.includes("javascript")) return "js";
  if (key.includes("typescript")) return "ts";
  if (key.includes("golang") || key === "go") return "go";
  if (key.includes("rust")) return "rs";
  if (key.includes("kotlin")) return "kt";
  if (key.includes("swift")) return "swift";
  if (key.includes("ruby")) return "rb";
  if (key.includes("php")) return "php";
  if (key.includes("scala")) return "scala";
  return "txt";
}

function buildSubmissionPath(submission) {
  const difficulty = normalizeDifficulty(submission.difficulty) || "unknown";
  const slug = sanitizeTextValue(submission.slug);
  return `leetcode/${difficulty}/${slug}.${languageToExtension(submission.language)}`;
}

function buildSubmissionContent(submission) {
  return [
    `# ${sanitizeTextValue(submission.title) || sanitizeTextValue(submission.slug)}`,
    "",
    `- Slug: ${sanitizeTextValue(submission.slug)}`,
    `- Difficulty: ${sanitizeTextValue(submission.difficulty)}`,
    `- Language: ${sanitizeTextValue(submission.language)}`,
    `- URL: ${sanitizeTextValue(submission.url)}`,
    `- Accepted At: ${new Date(submission.acceptedAt || Date.now()).toISOString()}`,
    "",
    "```",
    sanitizeTextValue(submission.code),
    "```",
    ""
  ].join("\n");
}

function applyGithubRepoFromUrl(state) {
  const repoUrl = sanitizeTextValue(state.github.repoUrl);
  if (!repoUrl) return;
  const parsed = parseRepoUrl(repoUrl);
  state.github.repoOwner = parsed.repoOwner;
  state.github.repoName = parsed.repoName;
}

async function getState() {
  const stored = await chrome.storage.local.get(["state"]);
  const merged = structuredClone(DEFAULT_STATE);
  if (stored.state) {
    Object.assign(merged, stored.state);
    merged.stats = { ...DEFAULT_STATE.stats, ...(stored.state.stats || {}) };
    merged.leetcodeStats = { ...DEFAULT_STATE.leetcodeStats, ...(stored.state.leetcodeStats || {}) };
    merged.settings = { ...DEFAULT_STATE.settings, ...(stored.state.settings || {}) };
    merged.github = { ...DEFAULT_STATE.github, ...(stored.state.github || {}) };
    merged.acceptedSubmissions = stored.state.acceptedSubmissions || [];
    merged.processedEventKeys = stored.state.processedEventKeys || [];
  }

  merged.settings.leetcodeUsername = sanitizeTextValue(merged.settings.leetcodeUsername);
  merged.github.repoUrl = sanitizeTextValue(merged.github.repoUrl);
  merged.github.pat = sanitizeTextValue(merged.github.pat);
  merged.github.repoOwner = sanitizeTextValue(merged.github.repoOwner);
  merged.github.repoName = sanitizeTextValue(merged.github.repoName);
  merged.github.branch = sanitizeTextValue(merged.github.branch) || DEFAULT_GITHUB_BRANCH;
  merged.github.syncedKeys = Array.isArray(merged.github.syncedKeys) ? merged.github.syncedKeys : [];
  merged.github.lastSyncError = sanitizeTextValue(merged.github.lastSyncError);

  if (!merged.github.repoUrl && merged.github.repoOwner && merged.github.repoName) {
    merged.github.repoUrl = formatRepoUrl(merged.github.repoOwner, merged.github.repoName);
  }
  if (merged.github.repoUrl) {
    try {
      applyGithubRepoFromUrl(merged);
    } catch {
      // Keep stored owner/name if URL is temporarily invalid while editing.
    }
  }

  return merged;
}

async function saveState(nextState) {
  await chrome.storage.local.set({ state: nextState });
}

function isGithubConfigured(state) {
  return Boolean(state.github.pat && state.github.repoOwner && state.github.repoName);
}

async function fetchLeetcodeStatsFromGraphql(username) {
  const query = `
    query userPublicProfile($username: String!) {
      matchedUser(username: $username) {
        submitStatsGlobal {
          acSubmissionNum {
            difficulty
            count
          }
        }
      }
    }
  `;
  const response = await fetch(LEETCODE_GRAPHQL_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query, variables: { username } }),
    cache: "no-store"
  });
  if (!response.ok) throw new Error(`LeetCode GraphQL sync failed (${response.status})`);
  const data = await response.json();
  const parsed = parseGraphqlSolvedPayload(data);
  if (!parsed) throw new Error("LeetCode user not found or stats unavailable");
  return parsed;
}

async function fetchLeetcodeStatsFromAlfaApi(username) {
  const url = `${LEETCODE_API_BASE}/${encodeURIComponent(username)}/solved`;
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`LeetCode stats sync failed (${response.status}): ${text}`);
  }
  return parseSolvedPayload(await response.json());
}

async function syncLeetcodeStats() {
  const state = await getState();
  if (!state.settings.leetcodeUsername) throw new Error("LeetCode username is not set");
  let parsed;
  let source = "api";
  let lastError = "";
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      parsed = await fetchLeetcodeStatsFromGraphql(state.settings.leetcodeUsername);
      source = "graphql";
      break;
    } catch (error) {
      lastError = error?.message || "Unknown GraphQL sync failure";
      try {
        parsed = await fetchLeetcodeStatsFromAlfaApi(state.settings.leetcodeUsername);
        source = "api";
        break;
      } catch (fallbackError) {
        lastError = fallbackError?.message || lastError;
      }
      if (attempt < 2) {
        const jitterMs = 300 + Math.floor(Math.random() * 500);
        await new Promise((resolve) => setTimeout(resolve, (attempt + 1) * 700 + jitterMs));
      }
    }
  }
  if (!parsed) throw new Error(lastError || "LeetCode stats sync failed");
  state.leetcodeStats = { ...state.leetcodeStats, ...parsed, syncedAt: Date.now(), source };
  await saveState(state);
  return state.leetcodeStats;
}

async function connectGithub(state) {
  const repoUrl = sanitizeTextValue(state.github.repoUrl);
  const pat = sanitizeTextValue(state.github.pat);
  if (!repoUrl) throw new Error("Enter your GitHub repo SSH/HTTPS URL");
  if (!pat) throw new Error("Enter a GitHub Personal Access Token (PAT)");

  applyGithubRepoFromUrl(state);
  await verifyGithubAccess({
    pat,
    repoOwner: state.github.repoOwner,
    repoName: state.github.repoName
  });
  state.github.connectedAt = Date.now();
  state.github.lastSyncError = "";
}

async function syncSubmissionToGithub(state, submission) {
  if (!isGithubConfigured(state)) return;
  if (!submission?.idempotencyKey) return;
  if (state.github.syncedKeys.includes(submission.idempotencyKey)) return;

  await upsertRepoFile({
    pat: state.github.pat,
    repoOwner: state.github.repoOwner,
    repoName: state.github.repoName,
    branch: state.github.branch || DEFAULT_GITHUB_BRANCH,
    path: buildSubmissionPath(submission),
    message: `chore(leetcode): sync ${sanitizeTextValue(submission.slug)}`,
    content: buildSubmissionContent(submission)
  });

  state.github.syncedKeys.unshift(submission.idempotencyKey);
  state.github.syncedKeys = state.github.syncedKeys.slice(0, 500);
  state.github.lastSyncAt = Date.now();
  state.github.lastSyncError = "";
}

async function syncPendingSubmissionsToGithub(state) {
  if (!isGithubConfigured(state)) {
    throw new Error("Connect GitHub with repo URL and PAT first");
  }
  for (const submission of state.acceptedSubmissions) {
    if (!submission?.idempotencyKey) continue;
    if (state.github.syncedKeys.includes(submission.idempotencyKey)) continue;
    await syncSubmissionToGithub(state, submission);
  }
}

async function updateSolvedStats(submission) {
  const state = await getState();
  const difficulty = normalizeDifficulty(submission.difficulty);
  const slug = sanitizeTextValue(submission.slug);
  if (!difficulty || !slug) return;
  const idempotencyKey = sanitizeTextValue(submission.idempotencyKey) ||
    `${slug}:${sanitizeTextValue(submission.language)}:${Math.floor((submission.acceptedAt || Date.now()) / 10000)}`;
  if (state.processedEventKeys.includes(idempotencyKey)) return;
  state.processedEventKeys.unshift(idempotencyKey);
  state.processedEventKeys = state.processedEventKeys.slice(0, 500);
  if (!state.stats.solvedMap[slug]) {
    state.stats.solvedMap[slug] = difficulty;
    state.stats[difficulty] += 1;
  }
  const acceptedSubmission = {
    title: sanitizeTextValue(submission.title),
    slug,
    difficulty,
    language: sanitizeTextValue(submission.language),
    code: sanitizeTextValue(submission.code),
    url: sanitizeTextValue(submission.url),
    acceptedAt: submission.acceptedAt || Date.now(),
    timeTakenMs: submission.timeTakenMs || null,
    idempotencyKey
  };
  state.acceptedSubmissions.unshift(acceptedSubmission);
  state.acceptedSubmissions = state.acceptedSubmissions.slice(0, 100);
  state.leetcodeStats = {
    ...state.leetcodeStats,
    easySolved: Math.max(state.leetcodeStats.easySolved || 0, state.stats.easy),
    mediumSolved: Math.max(state.leetcodeStats.mediumSolved || 0, state.stats.medium),
    hardSolved: Math.max(state.leetcodeStats.hardSolved || 0, state.stats.hard),
    source: "hybrid"
  };
  try {
    await syncSubmissionToGithub(state, acceptedSubmission);
  } catch (error) {
    state.github.lastSyncError = error?.message || "GitHub sync failed";
  }
  await saveState(state);
}

chrome.runtime.onInstalled.addListener(async () => {
  const state = await getState();
  await saveState(state);
  chrome.alarms.create("periodicLeetcodeSync", { periodInMinutes: 60 });
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create("periodicLeetcodeSync", { periodInMinutes: 60 });
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== "periodicLeetcodeSync") return;
  try {
    await syncLeetcodeStats();
    const state = await getState();
    await syncPendingSubmissionsToGithub(state);
    await saveState(state);
  } catch {
    // Best-effort periodic sync.
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    if (message.type === "problemPageLoaded") {
      sendResponse({ ok: true });
      return;
    }
    if (message.type === "acceptedSubmission") {
      await updateSolvedStats(message.payload || {});
      sendResponse({ ok: true });
      return;
    }
    if (message.type === "syncLeetcodeStats") {
      const stats = await syncLeetcodeStats();
      sendResponse({ ok: true, stats });
      return;
    }
    if (message.type === "syncPendingGithub") {
      const state = await getState();
      await syncPendingSubmissionsToGithub(state);
      await saveState(state);
      sendResponse({ ok: true });
      return;
    }
    if (message.type === "getState") {
      const state = await getState();
      const safeState = structuredClone(state);
      if (safeState.github?.pat) {
        safeState.github.pat = "••••••••";
      }
      sendResponse({ ok: true, state: safeState });
      return;
    }
    if (message.type === "saveSettings") {
      const state = await getState();
      const incoming = message.settings || {};
      state.settings.leetcodeUsername = sanitizeTextValue(incoming.leetcodeUsername);
      await saveState(state);
      sendResponse({ ok: true });
      return;
    }
    if (message.type === "saveGithubSettings") {
      const state = await getState();
      const incoming = message.settings || {};
      state.github.repoUrl = sanitizeTextValue(incoming.repoUrl);
      state.github.branch = sanitizeTextValue(incoming.branch) || DEFAULT_GITHUB_BRANCH;
      const incomingPat = sanitizeTextValue(incoming.pat);
      if (incomingPat && incomingPat !== "••••••••") {
        state.github.pat = incomingPat;
      }
      applyGithubRepoFromUrl(state);
      await saveState(state);
      sendResponse({ ok: true });
      return;
    }
    if (message.type === "connectGithub") {
      const state = await getState();
      const incoming = message.settings || {};
      state.github.repoUrl = sanitizeTextValue(incoming.repoUrl) || state.github.repoUrl;
      state.github.branch = sanitizeTextValue(incoming.branch) || state.github.branch || DEFAULT_GITHUB_BRANCH;
      const incomingPat = sanitizeTextValue(incoming.pat);
      if (incomingPat && incomingPat !== "••••••••") {
        state.github.pat = incomingPat;
      }
      applyGithubRepoFromUrl(state);
      if (!state.github.pat) {
        throw new Error("Enter a GitHub PAT with repo scope");
      }
      await connectGithub(state);
      await saveState(state);
      sendResponse({ ok: true });
      return;
    }
    sendResponse({ ok: false, error: "Unknown message" });
  })().catch((error) => {
    sendResponse({ ok: false, error: error.message });
  });
  return true;
});
