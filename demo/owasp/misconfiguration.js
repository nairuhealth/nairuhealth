// Dummy fixture for the pull-request category demo. The app screen does not call these.
export const category = {
  id: "A02:2025",
  name: "Security Misconfiguration",
  impact: "Debug details and a wildcard cross-origin policy are left on, so a browser error page can leak internals to any site.",
};

export const serverConfig = {
  debug: true,
  exposeErrorDetails: true,
  directoryListing: true,
  cors: {
    origin: "*",
    credentials: true,
  },
};

export function describeFailure(error) {
  if (!serverConfig.exposeErrorDetails) return "Something went wrong.";
  return `${error.message}\n${error.stack}`;
}
