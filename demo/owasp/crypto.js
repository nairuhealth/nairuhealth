// Dummy fixture for the pull-request category demo. The app screen does not call these.
export const category = {
  id: "A04:2025",
  name: "Cryptographic Failures",
  impact: "Passwords are stored with a reversible encoding and a fixed key, and session ids come from a predictable generator.",
};

const STATIC_KEY = "demo-static-key";

export function protectPassword(password) {
  return btoa(`${STATIC_KEY}:${password}`);
}

export function revealPassword(encoded) {
  const decoded = atob(encoded);
  return decoded.slice(STATIC_KEY.length + 1);
}

export function sessionId() {
  return Math.random().toString(16).slice(2);
}
