export function parseRepoUrl(rawUrl) {
  const url = String(rawUrl || "").trim();
  if (!url) {
    throw new Error("Enter a GitHub repo URL");
  }

  const sshMatch = url.match(/^git@github\.com:([^/]+)\/(.+?)(?:\.git)?$/i);
  if (sshMatch) {
    return { repoOwner: sshMatch[1], repoName: sshMatch[2].replace(/\.git$/i, "") };
  }

  const sshProtoMatch = url.match(/^ssh:\/\/git@github\.com\/([^/]+)\/(.+?)(?:\.git)?$/i);
  if (sshProtoMatch) {
    return { repoOwner: sshProtoMatch[1], repoName: sshProtoMatch[2].replace(/\.git$/i, "") };
  }

  const httpsMatch = url.match(/github\.com\/([^/]+)\/([^/?#]+)/i);
  if (httpsMatch) {
    return {
      repoOwner: httpsMatch[1],
      repoName: httpsMatch[2].replace(/\.git$/i, "")
    };
  }

  throw new Error("Use SSH (git@github.com:owner/repo.git) or HTTPS GitHub URL");
}

export function formatRepoUrl(repoOwner, repoName) {
  if (!repoOwner || !repoName) return "";
  return `git@github.com:${repoOwner}/${repoName}.git`;
}

function encodePath(path) {
  return path
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function b64Encode(content) {
  return btoa(unescape(encodeURIComponent(content)));
}

export async function verifyGithubAccess({ pat, repoOwner, repoName }) {
  const response = await fetch(`https://api.github.com/repos/${repoOwner}/${repoName}`, {
    headers: githubHeaders(pat)
  });
  if (response.status === 401) {
    throw new Error("Invalid GitHub token (PAT)");
  }
  if (response.status === 404) {
    throw new Error("Repository not found or token lacks access");
  }
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`GitHub verify failed (${response.status}): ${text}`);
  }
  return response.json();
}

function githubHeaders(pat) {
  return {
    Authorization: `Bearer ${pat}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "leetcode-insights-extension"
  };
}

export async function upsertRepoFile({ pat, repoOwner, repoName, branch, path, message, content }) {
  const apiPath = encodePath(path);
  const apiUrl = `https://api.github.com/repos/${repoOwner}/${repoName}/contents/${apiPath}`;
  const headers = githubHeaders(pat);

  let sha;
  const existingResponse = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, {
    method: "GET",
    headers
  });
  if (existingResponse.ok) {
    const existing = await existingResponse.json();
    sha = existing.sha;
  }

  const putResponse = await fetch(apiUrl, {
    method: "PUT",
    headers: {
      ...headers,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      message,
      content: b64Encode(content),
      branch,
      sha
    })
  });

  if (!putResponse.ok) {
    const text = await putResponse.text();
    throw new Error(`GitHub file update failed (${putResponse.status}): ${text}`);
  }

  return putResponse.json();
}
