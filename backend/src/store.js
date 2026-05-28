const deviceAuthStore = new Map();
const sessionStore = new Map();
const idempotencyStore = new Set();

export function setDeviceTokens(deviceId, tokens) {
  deviceAuthStore.set(deviceId, { ...tokens, updatedAt: Date.now() });
}

export function getDeviceTokens(deviceId) {
  return deviceAuthStore.get(deviceId);
}

export function setSession(sessionId, payload) {
  sessionStore.set(sessionId, { ...payload, createdAt: Date.now() });
}

export function getSession(sessionId) {
  return sessionStore.get(sessionId);
}

export function markIdempotency(key) {
  idempotencyStore.add(key);
}

export function hasIdempotency(key) {
  return idempotencyStore.has(key);
}
