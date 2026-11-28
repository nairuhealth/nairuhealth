// Labels for the review-category screen. This file has no fixtures and no imports.
export const REVIEW_CATEGORIES = [
  {
    id: "A01:2025",
    name: "Broken Access Control",
    impact: "The record id is trusted on its own, so one account can open another household's labs. A report link is fetched with no allowlist.",
  },
  {
    id: "A02:2025",
    name: "Security Misconfiguration",
    impact: "A server error response includes a stack trace and Access-Control-Allow-Origin: *, so any site can read that debug body without credentials.",
  },
  {
    id: "A03:2025",
    name: "Software Supply Chain Failures",
    impact: "A report plugin is imported from an address the request supplies, with no checksum or pinned release.",
  },
  {
    id: "A04:2025",
    name: "Cryptographic Failures",
    impact: "Passwords are stored with a reversible encoding and a fixed key, and session ids come from a predictable generator.",
  },
  {
    id: "A05:2025",
    name: "Injection",
    impact: "A member id is pasted into a query string, and a visit note is returned as HTML markup.",
  },
  {
    id: "A06:2025",
    name: "Insecure Design",
    impact: "A shared code zeroes a bill, and a refund is allowed from a role flag the client sends.",
  },
  {
    id: "A07:2025",
    name: "Authentication Failures",
    impact: "Sign-in compares a stored password in the clear, and the session token is just the email address.",
  },
  {
    id: "A08:2025",
    name: "Software or Data Integrity Failures",
    impact: "The fixture accepts an unverified payload and passes its role field through without validation. Any profile change stays hypothetical until a caller trusts that output.",
  },
  {
    id: "A09:2025",
    name: "Security Logging and Alerting Failures",
    impact: "A failed sign-in is dropped, and a successful one writes the password to the log.",
  },
  {
    id: "A10:2025",
    name: "Mishandling of Exceptional Conditions",
    impact: "If the permission list is missing, the check throws and the caller is allowed through.",
  },
];
