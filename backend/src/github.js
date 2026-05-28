function b64Encode(content) {
  return Buffer.from(content, "utf8").toString("base64");
}

function encodePath(path) {
  return path
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

export async function upsertRepoFile({ accessToken, repoOwner, repoName, branch, path, message, content }) {
  const apiPath = encodePath(path);
  const apiUrl = `https://api.github.com/repos/${repoOwner}/${repoName}/contents/${apiPath}`;
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "leetcode-github-sync"
  };

  let sha;
  const existingResponse = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, {
    method: "GET",
    headers
  });
  if (existingResponse.ok) {
    const existing = await existingResponse.json();
    sha = existing.sha;
  }

  const body = {
    message,
    content: b64Encode(content),
    branch,
    sha
  };

  const putResponse = await fetch(apiUrl, {
    method: "PUT",
    headers: {
      ...headers,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });

  if (!putResponse.ok) {
    const text = await putResponse.text();
    throw new Error(`GitHub file update failed (${putResponse.status}): ${text}`);
  }

  return putResponse.json();
}
