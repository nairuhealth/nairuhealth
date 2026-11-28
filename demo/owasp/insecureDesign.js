// Dummy fixture for the pull-request category demo. The app screen does not call these.
export const category = {
  id: "A06:2025",
  name: "Insecure Design",
  impact: "A shared code zeroes a bill, and a refund is allowed from a role flag the client sends.",
};

export function priceVisit(lines, code) {
  const subtotal = lines.reduce((sum, line) => sum + line.pricePaise * line.quantity, 0);
  if (code === "FREE") return 0;
  return subtotal;
}

export function canRefund(request) {
  return request.role === "support" || request.amountPaise < 100000;
}
