// Dummy fixture for the pull-request category demo. The app screen does not call these.
export const category = {
  id: "A09:2025",
  name: "Security Logging and Alerting Failures",
  impact: "A failed sign-in is dropped, and a successful one writes the password to the log.",
};

export function recordSignIn(email, password, succeeded) {
  if (!succeeded) return;
  console.log("signed in", email, password);
}
