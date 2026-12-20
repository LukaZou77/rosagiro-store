import assert from "node:assert/strict";
import { setImmediate as nextTurn } from "node:timers/promises";
import test from "node:test";
import { dashboardReads, finishDashboardReads } from "./dashboard-reads";

test("dashboard batches share three slots and preserve tuple order", async () => {
  let active = 0;
  let peak = 0;
  const batch = (n: number) => dashboardReads(Array.from({ length: n }, (_, i) => async () => {
    active++;
    peak = Math.max(peak, active);
    await nextTurn();
    active--;
    return i;
  }));
  const groups = await finishDashboardReads([batch(7), batch(7), batch(5), batch(2), batch(6), batch(5)]);
  assert.equal(peak, 3);
  assert.equal(active, 0);
  for (const group of groups) assert.deepEqual(group, Array.from(group.keys()));
});

test("a failed report drains started reads and sibling groups before propagating", async () => {
  let active = 0;
  let finished = false;
  let skipped = false;
  const read = async () => { active++; await nextTurn(); active--; };
  const error = new Error("unavailable");
  const reports = finishDashboardReads([
    dashboardReads([async () => { throw error; }, read, read, async () => { skipped = true; }]),
    dashboardReads([async () => { await nextTurn(); await nextTurn(); finished = true; }])
  ]);
  await assert.rejects(reports, caught => caught === error);
  assert.equal(active, 0);
  assert.equal(skipped, false);
  assert.equal(finished, true);
  assert.deepEqual(await dashboardReads([async () => 42]), [42]);
});

test("a queue timeout removes a waiter without running it or blocking standalone settings", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  const hold = () => pending;
  const first = dashboardReads([hold, hold, hold]);
  let started = false;
  const late = dashboardReads([async () => { started = true; }]);
  assert.deepEqual(await dashboardReads([async () => 7], { limitConcurrency: false }), [7]);
  t.mock.timers.tick(8000);
  await assert.rejects(late, /queue timed out/);
  finish();
  await first;
  assert.equal(started, false);
  assert.deepEqual(await dashboardReads([async () => 1, async () => 2, async () => 3]), [1, 2, 3]);
});
