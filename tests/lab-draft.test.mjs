import test from "node:test";
import assert from "node:assert/strict";
import {
  emptyDraft, isB2cConsultation, programOf, withLab, togglePanel, addSingle, removeSingle, withHomeCollection,
  coversTest, singleIdsToSend, draftTotal, isEmptyDraft, draftFromOrder, sameSelection, labSendDecision,
} from "../src/utils/labDraft.ts";

const raidx = { id: 12, name: "Raidx", city: "Riyadh", hasHomeCollection: true };
const t = (id, price) => ({ labTestId: id, testName: `T${id}`, code: `C${id}`, patientPrice: price });
const menstrual = { id: 3, name: "Menstrual", nameAr: "باقة اضطرابات الدورة الشهرية", total: 78, available: true, tests: [t(60, 39), t(55, 39)] };
const poi = { id: 4, name: "POI", nameAr: "باقة قصور المبيض", total: 117, available: true, tests: [t(60, 39), t(55, 39), t(184, 39)] };

test("B2C rule mirrors the backend", () => {
  assert.equal(isB2cConsultation({ type: "womensHealth" }), true);
  assert.equal(isB2cConsultation({ type: "quick", subscription: { bundle: { type: "sexualHealth", whoSubscribes: "individual" } } }), true);
  assert.equal(isB2cConsultation({ type: "quick", subscription: { bundle: { type: "womensHealth", whoSubscribes: null } } }), true);
  assert.equal(isB2cConsultation({ type: "quick" }), false);
  assert.equal(isB2cConsultation({ type: "womensHealth", labConsultationType: "pre_test" }), false);
  assert.equal(isB2cConsultation({ type: "womensHealth", payment: { paymentMethod: "Through Organization Payment System" } }), false);
  assert.equal(isB2cConsultation({ type: "womensHealth", payment: { promotionalCode: { marketerProfile: { organization: { type: "Laboratory" } } } } }), false);
  assert.equal(isB2cConsultation({ type: "quick", subscription: { bundle: { type: "womensHealth", whoSubscribes: "organization" } } }), false);
  assert.equal(programOf({ type: "womensHealth" }), "womensHealth");
  assert.equal(programOf({ type: "quick", subscription: { bundle: { type: "sexualHealth", whoSubscribes: "individual" } } }), "sexualHealth");
});

test("singles inside a selected package are covered, not counted or sent twice", () => {
  let d = withLab(emptyDraft(), raidx);
  d = togglePanel(d, 3);
  d = addSingle(d, t(60, 39));
  d = addSingle(d, t(223, 350));
  assert.equal(coversTest(d, 60, [menstrual]), true);
  assert.equal(draftTotal(d, [menstrual]), 428);
  assert.deepEqual(singleIdsToSend(d, [menstrual]), [223]);
});

test("overlapping packages count shared tests once", () => {
  let d = withLab(emptyDraft(), raidx);
  d = togglePanel(togglePanel(d, 3), 4);
  assert.equal(draftTotal(d, [menstrual, poi]), 117);
});

test("lab change clears selection; home collection needs the service; remove single", () => {
  let d = withHomeCollection(addSingle(togglePanel(withLab(emptyDraft(), raidx), 3), t(1, 10)), true);
  assert.equal(d.homeCollection, true);
  assert.equal(removeSingle(d, 1).singles.length, 0);
  const other = withLab(d, { id: 99, name: "Other", hasHomeCollection: false });
  assert.equal(isEmptyDraft(other), true);
  assert.equal(other.homeCollection, false);
  assert.equal(withHomeCollection(other, true).homeCollection, false);
});

test("preload from unpaid and locked orders", () => {
  const unpaid = { id: 7, status: "awaiting_payment", labId: 12, homeCollection: true, items: [
    { labTestId: 60, testName: "TSH", price: 39, isService: false, panelId: 3 },
    { labTestId: 55, testName: "FSH", price: 39, isService: false, panelId: 3 },
    { labTestId: 223, testName: "SHBG", price: 350, isService: false, panelId: null },
    { labTestId: 999, testName: "Home sample collection", code: "HOME_COLLECTION", price: 100, isService: true, panelId: null },
  ] };
  const d = draftFromOrder(unpaid, raidx);
  assert.deepEqual(d.panelIds, [3]);
  assert.deepEqual(d.singles.map((s) => s.labTestId), [223]);
  assert.equal(d.homeCollection, true);
  assert.equal(d.locked, false);
  const locked = draftFromOrder({ ...unpaid, status: "sent_to_lab" }, raidx);
  assert.equal(locked.locked, true);
  assert.match(locked.lockedReason, /sent to the lab/);
  assert.match(draftFromOrder({ ...unpaid, status: "paid" }, raidx).lockedReason, /already paid/);
});

test("sameSelection is order-insensitive and includes home collection", () => {
  const a = addSingle(addSingle(togglePanel(withLab(emptyDraft(), raidx), 3), t(1, 1)), t(2, 2));
  const b = togglePanel(addSingle(addSingle(withLab(emptyDraft(), raidx), t(2, 2)), t(1, 1)), 3);
  assert.equal(sameSelection(a, b), true);
  assert.equal(sameSelection(a, withHomeCollection(b, true)), false);
  assert.equal(sameSelection(a, removeSingle(b, 1)), false);
});

test("send decision", () => {
  const picked = togglePanel(withLab(emptyDraft(), raidx), 3);
  assert.deepEqual(labSendDecision({ b2c: false, draft: picked, preloaded: null }), { send: false, notice: null });
  assert.deepEqual(labSendDecision({ b2c: true, draft: picked, preloaded: null }), { send: true, notice: null });
  assert.deepEqual(labSendDecision({ b2c: true, draft: withLab(emptyDraft(), raidx), preloaded: null }), { send: false, notice: null });
  const pre = draftFromOrder({ id: 7, status: "awaiting_payment", labId: 12, homeCollection: false, items: [{ labTestId: 60, testName: "TSH", price: 39, isService: false, panelId: 3 }] }, raidx);
  assert.deepEqual(labSendDecision({ b2c: true, draft: pre, preloaded: pre }), { send: false, notice: null });
  assert.deepEqual(labSendDecision({ b2c: true, draft: togglePanel(pre, 3), preloaded: pre }), { send: true, notice: "cancel" });
  const other = { id: 99, name: "O", hasHomeCollection: false };
  assert.deepEqual(labSendDecision({ b2c: true, draft: withLab(pre, other), preloaded: pre }), { send: true, notice: "cancel" });
  assert.deepEqual(labSendDecision({ b2c: true, draft: togglePanel(withLab(pre, other), 5), preloaded: pre }), { send: true, notice: "replace" });
  const lockedPre = { ...pre, locked: true, lockedReason: "x" };
  assert.deepEqual(labSendDecision({ b2c: true, draft: lockedPre, preloaded: lockedPre }), { send: false, notice: null });
});

test("locked draft: mutators return the same draft", () => {
  const locked = { ...togglePanel(withLab(emptyDraft(), raidx), 3), locked: true, lockedReason: "x" };
  assert.equal(withLab(locked, { id: 99, name: "O", hasHomeCollection: false }), locked);
  assert.equal(togglePanel(locked, 4), locked);
  assert.equal(addSingle(locked, t(1, 1)), locked);
  assert.equal(removeSingle(locked, 1), locked);
  assert.equal(withHomeCollection(locked, true), locked);
});

test("mutators do not mutate their input", () => {
  const base = addSingle(togglePanel(withLab(emptyDraft(), raidx), 3), t(1, 1));
  const snapshot = JSON.parse(JSON.stringify(base));
  withLab(base, { id: 99, name: "O", hasHomeCollection: false });
  togglePanel(base, 4);
  togglePanel(base, 3);
  addSingle(base, t(2, 2));
  removeSingle(base, 1);
  withHomeCollection(base, true);
  assert.deepEqual(base, snapshot);
});

test("draftFromOrder skips items with a null labTestId", () => {
  const d = draftFromOrder({
    id: 1, status: "awaiting_payment", labId: 12, homeCollection: false,
    items: [
      { labTestId: null, testName: "Orphan", price: 5, isService: false, panelId: null },
      { labTestId: 60, testName: "TSH", price: 39, isService: false, panelId: null },
    ],
  }, raidx);
  assert.deepEqual(d.singles.map((s) => s.labTestId), [60]);
});

test("send decision: replace from an unpriced preload", () => {
  const unpriced = draftFromOrder({ id: 2, status: "awaiting_payment", labId: null, homeCollection: false, items: [{ labTestId: 60, testName: "TSH", price: 39, isService: false, panelId: null }] }, null);
  assert.equal(unpriced.lab, null);
  const picked = togglePanel(withLab(emptyDraft(), raidx), 3);
  // preloaded.lab is null, so the lab-id comparison counts as a change.
  assert.deepEqual(labSendDecision({ b2c: true, draft: picked, preloaded: unpriced }), { send: true, notice: "replace" });
});

test("send decision: lab chosen, nothing preloaded, empty draft does not send", () => {
  assert.deepEqual(labSendDecision({ b2c: true, draft: withLab(emptyDraft(), raidx), preloaded: null }), { send: false, notice: null });
});
