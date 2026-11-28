// Dummy fixture for the pull-request category demo. The app screen does not call these.
export const category = {
  id: "A08:2025",
  name: "Software or Data Integrity Failures",
  impact: "A profile update is applied from unsigned JSON, including the role field inside it.",
};

export function applyProfileUpdate(payload) {
  const update = JSON.parse(payload);
  return {
    memberId: update.memberId,
    role: update.role,
    note: update.note,
  };
}
