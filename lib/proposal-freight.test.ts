import assert from "node:assert/strict";
import test from "node:test";
import { confirmedFreight, normalizeFreight, rateForCep } from "./proposal-freight";

const input = { cep: "12345-678", freteCentavos: 3210, prazoDias: 4 };
const approvedAt = new Date("2026-06-18T17:00:00.000Z");
const row = {
  freightCep: "12345678", freightCents: 3210, freightDays: 4, freightApprovedAt: approvedAt,
  expiresAt: new Date("2026-06-22T12:00:00.000Z")
};

test("manual freight requires a complete CEP, positive integer cents and a valid number of days", () => {
  assert.deepEqual(normalizeFreight(input), { ...input, cep: "12345678" });
  for (const fields of [{cep:"00000-000"}, {cep:"1234-5678"}, {cep:"1234567a"}, {freteCentavos:0},
    {freteCentavos:7.1}, {freteCentavos:2147483647}, {prazoDias:0}, {prazoDias:366}, {prazoDias:1.5}]) {
    assert.equal(normalizeFreight({...input, ...fields}), null);
  }
});

test("approved quote includes only the agreed amount and days for the designated destination", () => {
  const rate = confirmedFreight(row)!;
  const now = approvedAt.getTime();
  assert.deepEqual(rateForCep(rate, input.cep, now), {freteCentavos:3210, prazoDias:4});
  assert.equal(rateForCep(rate, "12345679", now), null);
  assert.equal(rateForCep(rate, input.cep, now - 1), null);
  assert.ok(rateForCep(rate, input.cep, now + 7199999));
  assert.equal(rateForCep(rate, input.cep, now + 7200000), null);
});

test("manual freight expires at the earlier of the link deadline and São Paulo midnight", () => {
  const late = confirmedFreight({...row, freightApprovedAt: new Date("2026-06-19T02:50:30Z")})!;
  assert.equal(late.validUntil.toISOString(), "2026-06-19T03:00:00.000Z");
  assert.equal(rateForCep(late, input.cep, late.validUntil.getTime()), null);
  const early = confirmedFreight({...row, expiresAt: new Date(approvedAt.getTime()+1000)})!;
  assert.equal(early.validUntil.getTime(), approvedAt.getTime()+1000);
});

test("no implicit fallback to automatic shipping for a partially stored approval", () => {
  assert.throws(() => confirmedFreight({...row, freightCents:null}));
  assert.equal(confirmedFreight({...row, freightCep:null, freightCents:null, freightDays:null, freightApprovedAt:null}), null);
});
