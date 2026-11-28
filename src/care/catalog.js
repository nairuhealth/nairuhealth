export const MEMBERS = [
  { id: "m_yathi", name: "Yathi", email: "yathi@example.test" },
  { id: "m_parent", name: "Parent", email: "parent@example.test" },
];

export const LAB_PANELS = [
  { sku: "cbc", name: "Complete blood count", pricePaise: 45000 },
  { sku: "lipid", name: "Lipid panel", pricePaise: 89000 },
  { sku: "hba1c", name: "HbA1c", pricePaise: 65000 },
  { sku: "vitd", name: "Vitamin D", pricePaise: 120000 },
  { sku: "tsh", name: "Thyroid stimulating hormone", pricePaise: 39900 },
  { sku: "kft", name: "Kidney function", pricePaise: 75000 },
];

export const MEDICATIONS = [
  { memberId: "m_yathi", sku: "vitd", name: "Vitamin D", quantity: 8 },
];

export const SAMPLE_VISITS = [
  {
    id: "v_1001",
    memberId: "m_yathi",
    email: "yathi@example.test",
    drawnOn: "2026-11-02",
    lines: [
      { sku: "lipid", quantity: 1 },
      { sku: "vitd", quantity: 1 },
    ],
    note: "Fasting sample. Recheck vitamin D in 8 weeks.",
  },
  {
    id: "v_1002",
    memberId: "m_parent",
    email: "parent@example.test",
    drawnOn: "2026-10-18",
    lines: [
      { sku: "cbc", quantity: 1 },
      { sku: "kft", quantity: 1 },
      { sku: "hba1c", quantity: 1 },
    ],
    note: "Morning draw before breakfast.",
  },
];

export function panelBySku(sku) {
  return LAB_PANELS.find((panel) => panel.sku === sku);
}

export function medicationFor(memberId, sku) {
  return MEDICATIONS.find((row) => row.memberId === memberId && row.sku === sku);
}
