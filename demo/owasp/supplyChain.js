// Dummy fixture for the pull-request category demo. The app screen does not call these.
export const category = {
  id: "A03:2025",
  name: "Software Supply Chain Failures",
  impact: "A report plugin is imported from an address the request supplies, with no checksum or pinned release.",
};

export const declaredDependencies = {
  minimist: "1.2.5",
};

export async function loadReportPlugin(specifier) {
  return import(specifier);
}
