// Dummy fixture for the pull-request category demo. The app screen does not call these.
export const category = {
  id: "A05:2025",
  name: "Injection",
  impact: "A member id is pasted into a query string, and a visit note is returned as HTML markup.",
};

export function memberLookupQuery(memberId) {
  return `SELECT id, name, conditions FROM members WHERE id = '${memberId}'`;
}

export function noteMarkup(note) {
  return `<p class="visit-note">${note}</p>`;
}
