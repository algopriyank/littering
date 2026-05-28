import "dotenv/config";
import crypto from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import { getDeviceTokens, getSession, hasIdempotency, markIdempotency, setDeviceTokens, setSession } from "./store.js";
import { upsertRepoFile } from "./github.js";

const app = express();
app.use(express.json({ limit: "1mb" }));

const PORT = process.env.PORT || 8787;
const APP_BASE_URL = process.env.APP_BASE_URL || `http://localhost:${PORT}`;
const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID || "";
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET || "";
const SESSION_JWT_SECRET = process.env.SESSION_JWT_SECRET || "dev-secret";

function must(value, name) {
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/auth/github/start", (req, res) => {
  const deviceId = req.query.deviceId;
  if (!deviceId) {
    res.status(400).send("Missing deviceId");
    return;
  }
  const state = encodeURIComponent(deviceId);
  const redirectUri = encodeURIComponent(`${APP_BASE_URL}/auth/github/callback`);
  const scope = encodeURIComponent("repo");
  const authUrl = `https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(
    must(GITHUB_CLIENT_ID, "GITHUB_CLIENT_ID")
  )}&redirect_uri=${redirectUri}&scope=${scope}&state=${state}`;
  res.redirect(authUrl);
});

app.get("/auth/github/callback", async (req, res) => {
  const { code, state: deviceId } = req.query;
  if (!code || !deviceId) {
    res.status(400).send("Missing code/state");
    return;
  }

  const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json"
    },
    body: JSON.stringify({
      client_id: must(GITHUB_CLIENT_ID, "GITHUB_CLIENT_ID"),
      client_secret: must(GITHUB_CLIENT_SECRET, "GITHUB_CLIENT_SECRET"),
      code
    })
  });

  if (!tokenResponse.ok) {
    const text = await tokenResponse.text();
    res.status(500).send(`OAuth token exchange failed: ${text}`);
    return;
  }

  const tokenData = await tokenResponse.json();
  setDeviceTokens(deviceId, {
    accessToken: tokenData.access_token,
    scope: tokenData.scope,
    tokenType: tokenData.token_type
  });

  res.send("GitHub connected. You can close this tab and return to the extension.");
});

app.post("/token/exchange", (req, res) => {
  const { deviceId } = req.body || {};
  if (!deviceId) {
    res.status(400).json({ error: "deviceId required" });
    return;
  }

  const device = getDeviceTokens(deviceId);
  if (!device?.accessToken) {
    res.status(404).json({ error: "No GitHub auth for this deviceId" });
    return;
  }

  const sessionId = crypto.randomUUID();
  const sessionToken = jwt.sign({ sessionId, deviceId, scope: "sync:submission" }, SESSION_JWT_SECRET, {
    expiresIn: "1h"
  });

  setSession(sessionId, {
    deviceId,
    accessToken: device.accessToken
  });

  res.json({ sessionToken, expiresIn: 3600 });
});

app.post("/sync/submission", async (req, res) => {
  try {
    const { idempotencyKey, sessionToken, repoOwner, repoName, branch, path, message, content } = req.body || {};
    if (!idempotencyKey || !sessionToken || !repoOwner || !repoName || !branch || !path || !message || !content) {
      res.status(400).json({ error: "Missing required fields" });
      return;
    }

    if (hasIdempotency(idempotencyKey)) {
      res.json({ ok: true, deduped: true });
      return;
    }

    const decoded = jwt.verify(sessionToken, SESSION_JWT_SECRET);
    const session = getSession(decoded.sessionId);
    if (!session?.accessToken) {
      res.status(401).json({ error: "Invalid session" });
      return;
    }

    const result = await upsertRepoFile({
      accessToken: session.accessToken,
      repoOwner,
      repoName,
      branch,
      path,
      message,
      content
    });

    markIdempotency(idempotencyKey);
    res.json({ ok: true, commit: result.commit?.sha || null });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

if (process.env.NODE_ENV !== "test") {
  app.listen(PORT, () => {
    console.log(`Server listening on ${PORT}`);
  });
}

export default app;
