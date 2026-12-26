type FreightRow = { shippingCents: number; jtDispatch: { actualCostCents: number | null } | null };

export function freightDifference(row: FreightRow) {
  const cost = row.jtDispatch?.actualCostCents;
  return cost == null || cost <= 0 ? null : row.shippingCents - cost;
}

// Input consists of settled orders only. The gross difference and its mean
// use the same reconciled subset, including losses and break-even shipments.
export function summarizeFreight(rows: FreightRow[]) {
  let collected = 0, reconciled = 0, matchedCollected = 0, paid = 0, losses = 0;
  for (const row of rows) {
    collected += row.shippingCents;
    const difference = freightDifference(row);
    if (difference === null) continue;
    reconciled++;
    matchedCollected += row.shippingCents;
    paid += row.shippingCents - difference;
    if (difference < 0) losses++;
  }
  return freightTotals(rows.length, reconciled, collected, matchedCollected, paid, losses);
}

export function freightTotals(total: number, reconciled: number, collected: number, matchedCollected: number, paid: number, losses: number) {
  const gross = matchedCollected - paid;
  return {
    collected, reconciled, matchedCollected, losses, pending: total - reconciled,
    paid: reconciled ? paid : null,
    gross: reconciled ? gross : null,
    mean: reconciled ? Math.sign(gross) * Math.round(Math.abs(gross) / reconciled) : null
  };
}
