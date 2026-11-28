// Dummy fixture for the pull-request category demo. The app screen does not call these.
export const category = {
  id: "A07:2025",
  name: "Authentication Failures",
  impact: "Sign-in compares a stored password in the clear, and the session token is just the email address.",
};

const accounts = [
  { email: "admin@example.test", password: "admin123", role: "admin" },
];

export function signIn(email, password) {
  const account = accounts.find((row) => row.email === email && row.password === password);
  if (!account) return null;
  return { token: account.email, role: account.role };
}
