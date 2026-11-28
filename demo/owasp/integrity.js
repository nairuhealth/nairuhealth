// Dummy fixture for the pull-request category demo. The app screen does not call these.
export const category = {
  id: "A08:2025",
  name: "Software or Data Integrity Failures",
  impact: "The fixture accepts an unverified payload and passes its role field through without validation. Any profile change stays hypothetical until a caller trusts that output.",
};

export function applyProfileUpdate(payload) {
  const update = JSON.parse(payload);
  return {
    memberId: update.memberId,
    role: update.role,
    note: update.note,
  };
}
