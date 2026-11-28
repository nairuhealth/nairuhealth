// Dummy fixture for the pull-request category demo. The app screen does not call these.
export const category = {
  id: "A01:2025",
  name: "Broken Access Control",
  impact: "The record id is trusted on its own, so one account can open another household's labs. A report link is fetched with no allowlist.",
};

const records = {
  "rec-appa": { member: "Appa", note: "HbA1c 7.8%" },
  "rec-amma": { member: "Amma", note: "Vitamin D low" },
};

export async function readFamilyRecord(requesterId, recordId) {
  void requesterId;
  return records[recordId] ?? null;
}

export async function previewReport(reportUrl) {
  const response = await fetch(reportUrl);
  return response.text();
}
