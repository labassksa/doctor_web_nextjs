# Women's Health MVP: Doctor Web Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring the doctor web app to parity with the doctor mobile app: lab → packages/tests picker on the prescription page for women's and sexual health consultations, lab orders and result files in the chat, and the women's health intake.

**Architecture:** Next.js 14 app router client pages with `axios` + `localStorage.labass_doctor_token` (existing pattern). All selection/eligibility logic lives in a pure module `src/utils/labDraft.ts` (ported from the mobile app's `LabDraft`) tested with `node --test` (Node 22 strips types; erasable syntax only). Non-B2C consultations keep today's Algolia lab-test modal and request shape unchanged.

**Tech Stack:** Next.js 14, React, TypeScript, Tailwind, axios, Algolia (existing), `node:test`.

**Spec:** `../backend/docs/superpowers/specs/2026-12-30-womens-health-mvp-design.md` section 7D. Backend contract actually shipped: `../backend/docs/client-contracts/b2c-package-and-single-visit.md` section 11. Reference implementation (already reviewed and shipped): `../doctor_flutter/lib/features/prescription/{lab_draft.dart,lab_order_section.dart,prescription_screen.dart}` and `../doctor_flutter/lib/models/consultation.dart` (`isB2cProgram`).

## Global Constraints

- Branch `feat/womens-health-mvp` from `develop`. Commit after every task.
- UI language: English (like the rest of doctor web). Patient-entered data and Arabic package names shown as received.
- **B2C rule (must match backend `labChannelOf`):** a consultation is B2C only if: `labConsultationType` is empty; the payment's promo-code marketer organization type is not `laboratory` (case-insensitive; also check `consultation.promotionalCode` if present); `payment.paymentMethod !== "Through Organization Payment System"`; and either `subscription.bundle.type` ∈ {`womensHealth`, `sexualHealth`} with `bundle.whoSubscribes` null or `individual`, or `type` ∈ {`womensHealth`, `sexualHealth`}.
- Prescription request (POST `/consultations/:id/prescription`):
  - Legacy (non-B2C): exactly `{ drugs, diagnoses, allergies, labTestsIds }` as today.
  - B2C: `{ drugs, diagnoses, allergies, labId, labPanelIds, labTestsIds, homeCollection }` only when the lab section will be sent; otherwise `{ drugs, diagnoses, allergies }` with **no lab keys** (locked order, no lab chosen with nothing preloaded, or unchanged preloaded selection).
  - Send lab fields when: B2C && not locked && lab chosen && selection differs from the preload && (selection non-empty || an editable (unpaid) order was preloaded). An empty selection with a preloaded unpaid order cancels it (confirm dialog says so); a changed lab replaces it (confirm dialog says so).
  - Response: `{ message, labOrderId, labOrderLocked }`. If `labOrderLocked` is true and the client didn't know the order was locked, show: `The prescription was issued. The lab order was already paid or sent, so its tests were not changed.`
  - Errors: show the server `message` (`LAB_TEST_UNAVAILABLE`, `LAB_PANEL_UNAVAILABLE`, `LAB_NOT_FOUND`, `HOME_COLLECTION_UNAVAILABLE`, `NOT_CONSULTATION_DOCTOR`, `BAD_LAB_SELECTION`).
- "Issue" must be blocked when nothing will actually be sent (no drugs, diagnoses, allergies, and the lab part won't be sent) — no blank prescriptions.
- Endpoints (JWT `labass_doctor_token`): `GET /lab-orders/labs`, `GET /labs/:labId/catalog?q=&limit=`, `GET /labs/:labId/panels?program=`, `GET /consultations/:id/lab-orders`, `GET /lab-orders/:id/results/:resultId` (bytes). Shapes as in the contract §11 (same as the mobile plan's Global Constraints).
- Package totals dedupe tests shared by several selected packages (sum unique test prices).
- Result files: fetched with the token as a blob, opened via object URL (revoked after 60 s); never a public URL.
- Verification per task: `npm run lint` and the relevant `node --test` file; `npm run build` in Task 5.

## Review Focus

- **Non-B2C consultation:** prescription page and request byte-identical to today (Algolia modal, `labTestsIds` always present). Task 3.
- **Consultation load failure / still loading:** never blocks a drugs-only prescription; Issue disabled only until the consultation load settles; on failure, legacy behaviour. Task 3.
- **Locked or unchanged preloaded order:** no lab keys sent; a locked order alone can't make a prescription issuable. Tasks 1 and 3.
- **Overlapping packages** (Raidx packages share E2/FSH/LH/Prolactin/TSH): total counts each test once. Task 1.
- **Result download failure:** inline error, list stays usable. Task 4.

---

### Task 1: Pure lab draft and eligibility logic

**Files:**
- Create: `src/utils/labDraft.ts`, `tests/lab-draft.test.mjs`
- Modify: `package.json` (script `test:lab-draft`)

**Interfaces:**
- Produces (exported from `src/utils/labDraft.ts`):
  - `interface LabSummary { id: number; name: string; city?: string | null; hasHomeCollection: boolean }`
  - `interface LabTest { labTestId: number; testName: string; nameAr?: string | null; code?: string | null; patientPrice: number; sendOut?: boolean }`
  - `interface LabPanel { id: number; name: string; nameAr: string; total: number; available: boolean; tests: LabTest[] }`
  - `interface LabOrderItem { labTestId: number | null; testName: string; code?: string | null; price: number; isService: boolean; panelId: number | null }`
  - `interface ConsultationLabOrder { id: number; status: string; labId: number | null; labName?: string | null; labCity?: string | null; homeCollection: boolean; items: LabOrderItem[] }`
  - `interface LabDraft { lab: LabSummary | null; panelIds: number[]; singles: LabTest[]; homeCollection: boolean; locked: boolean; lockedReason: string | null }`
  - `emptyDraft(): LabDraft`
  - `isB2cConsultation(c: any): boolean` (rule in Global Constraints)
  - `programOf(c: any): string | null` — the B2C program key for the panels `program` filter
  - `withLab(d, lab)`, `togglePanel(d, panelId)`, `addSingle(d, test)`, `removeSingle(d, labTestId)`, `withHomeCollection(d, on)` — return new drafts (lab change clears selection and home collection; home collection only if `lab.hasHomeCollection`; no-ops when locked)
  - `coversTest(d, labTestId, panels): boolean`, `singleIdsToSend(d, panels): number[]`, `draftTotal(d, panels): number` (unique tests), `isEmptyDraft(d): boolean`
  - `isLockedOrder(o): boolean` (status not `awaiting_payment` and not `cancelled`), `draftFromOrder(o, lab): LabDraft` (locked reason: `This order was already paid; its tests can no longer be changed.` for `paid`, otherwise `This order was already sent to the lab; its tests can no longer be changed.`)
  - `sameSelection(a, b): boolean` (lab id, panel set, single-id set, homeCollection)
  - `labSendDecision(p: { b2c: boolean; draft: LabDraft; preloaded: LabDraft | null }): { send: boolean; notice: null | "cancel" | "replace" }` — implements the send rule; `notice` is `"cancel"` when an editable preloaded order exists and the draft is empty, `"replace"` when its lab changed.

- [ ] **Step 1: Create the branch**

```bash
cd /Users/mostafayassin/Projects/labass/doctor_web_nextjs
git checkout develop && git pull --ff-only && git checkout -b feat/womens-health-mvp
```

- [ ] **Step 2: Write the failing tests**

`tests/lab-draft.test.mjs`:

```js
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
  assert.deepEqual(labSendDecision({ b2c: true, draft: withLab(pre, { id: 99, name: "O", hasHomeCollection: false }), preloaded: pre }), { send: true, notice: "cancel" });
  const lockedPre = { ...pre, locked: true, lockedReason: "x" };
  assert.deepEqual(labSendDecision({ b2c: true, draft: lockedPre, preloaded: lockedPre }), { send: false, notice: null });
});
```

(For a lab change the draft is emptied, so the notice is `"cancel"`; `"replace"` is returned when the lab changed AND the new draft is non-empty — add one assertion for that: `labSendDecision({ b2c: true, draft: togglePanel(withLab(pre, other), 5), preloaded: pre })` → `{ send: true, notice: "replace" }` with `const other = { id: 99, name: "O", hasHomeCollection: false }`.)

Add to `package.json` scripts: `"test:lab-draft": "node --test tests/lab-draft.test.mjs"`.

- [ ] **Step 3: Run to verify failure**

Run: `npm run test:lab-draft`
Expected: FAIL (module not found).

- [ ] **Step 4: Implement** `src/utils/labDraft.ts` with the interfaces above (pure functions over plain objects; arrays copied, never mutated). Key bodies:

```ts
const B2C = ["womensHealth", "sexualHealth"];
const THROUGH_ORG = "Through Organization Payment System";

export function isB2cConsultation(c: any): boolean {
  if (!c) return false;
  if (c.labConsultationType) return false;
  const orgType = (c.payment?.promotionalCode?.marketerProfile?.organization?.type ?? c.promotionalCode?.marketerProfile?.organization?.type ?? "").toString().toLowerCase();
  if (orgType === "laboratory") return false;
  if (c.payment?.paymentMethod === THROUGH_ORG) return false;
  return programOf(c) !== null;
}

export function programOf(c: any): string | null {
  const bundle = c?.subscription?.bundle;
  const who = bundle?.whoSubscribes ?? null;
  if (bundle?.type && B2C.includes(bundle.type) && (who === null || who === "individual")) return bundle.type;
  if (c?.type && B2C.includes(c.type)) return c.type;
  return null;
}

export function draftTotal(d: LabDraft, panels: LabPanel[]): number {
  const prices = new Map<number, number>();
  for (const p of panels.filter((p) => d.panelIds.includes(p.id))) for (const t of p.tests) prices.set(t.labTestId, t.patientPrice);
  for (const s of d.singles) if (!prices.has(s.labTestId)) prices.set(s.labTestId, s.patientPrice);
  return Math.round([...prices.values()].reduce((a, b) => a + b, 0) * 100) / 100;
}

export function labSendDecision(p: { b2c: boolean; draft: LabDraft; preloaded: LabDraft | null }): { send: boolean; notice: null | "cancel" | "replace" } {
  const { b2c, draft, preloaded } = p;
  if (!b2c || draft.locked || !draft.lab) return { send: false, notice: null };
  if (preloaded && sameSelection(preloaded, draft)) return { send: false, notice: null };
  const editablePreload = !!preloaded && !preloaded.locked && !isEmptyDraft(preloaded);
  if (isEmptyDraft(draft)) return editablePreload ? { send: true, notice: "cancel" } : { send: false, notice: null };
  if (editablePreload && preloaded!.lab?.id !== draft.lab.id) return { send: true, notice: "replace" };
  return { send: true, notice: null };
}
```

`withLab` keeps the draft when the lab id is unchanged; otherwise returns `{ ...emptyDraft(), lab, locked: d.locked, lockedReason: d.lockedReason }`. Mutators return `d` unchanged when `d.locked`. `draftFromOrder` takes panel ids from items with `panelId`, singles from items with `panelId === null && !isService && labTestId !== null` (price → `patientPrice`).

- [ ] **Step 5: Run the tests, lint, commit**

Run: `npm run test:lab-draft && npm run lint`

```bash
git add src/utils/labDraft.ts tests/lab-draft.test.mjs package.json
git commit -m "feat(lab-orders): pure lab draft, eligibility and send rules for the prescription page"
```

---

### Task 2: Lab API controllers and request fields

**Files:**
- Create: `src/app/chat/[consultationId]/prescription/_controllers/labs.ts`
- Modify: `src/app/chat/[consultationId]/prescription/_controllers/issueOrUpdatePrescription.ts`

**Interfaces:**
- Produces:
  - `getLabs(): Promise<LabSummary[]>`, `getLabCatalog(labId: number, q: string): Promise<LabTest[]>`, `getLabPanels(labId: number, program?: string | null): Promise<LabPanel[]>`, `getConsultationLabOrders(consultationId: number): Promise<ConsultationLabOrderView[]>` (doctor view incl. `lab`, `patientAmount`, `patientPayment`, `coveredByProgram`, `results`), `labResultUrl(orderId, resultId): string`, `openLabResultFile(orderId, resultId, fileName): Promise<void>` (blob with `labass_doctor_token`, object URL, revoke after 60 s; throws `Error("Could not open the file.")`).
  - Money and decimals parsed with `Number(...)`.
  - `issueOrUpdatePrescription(consultationId, drugs, diagnoses, allergies, labTestsIds?: number[] | null, lab?: { labId: number; labPanelIds: number[]; homeCollection: boolean } | null)` — builds the body: legacy callers pass `labTestsIds` (array) and no `lab` → body exactly as before; B2C with `lab` → adds `labId`, `labPanelIds`, `labTestsIds`, `homeCollection`; B2C without sending (`labTestsIds === null`, `lab === null`) → body has only drugs/diagnoses/allergies. Returns `response.data`. Keeps the existing 401 handling; on other errors rethrows an `Error` whose message is the server `message` when present.

- [ ] **Step 1: Implement** both files following the existing controller style (token from `localStorage.getItem("labass_doctor_token")`, `process.env.NEXT_PUBLIC_API_URL`). Remove the `console.log` of the token in `issueOrUpdatePrescription.ts` (it logs a secret).

- [ ] **Step 2: Verify and commit**

Run: `npm run lint`

```bash
git add "src/app/chat/[consultationId]/prescription/_controllers"
git commit -m "feat(prescription): lab catalogue API and optional lab fields on the prescription request"
```

---

### Task 3: Prescription page lab picker

**Files:**
- Create: `src/app/chat/[consultationId]/prescription/_components/LabOrderSection.tsx`
- Modify: `src/app/chat/[consultationId]/prescription/page.tsx`, `src/app/chat/_presc-components/confirmationModal.tsx` (accept an optional `labSummary?: string[]` to render instead of `selectedLabTests` when provided)

**Interfaces:**
- Consumes: Task 1 (`labDraft.ts`), Task 2 controllers, existing `getConsultationById` (`src/app/chat/_controller/getConsultationById.ts`).
- Produces: `LabOrderSection({ draft, onChange, labs, panels, loading, error, search })` mirroring the mobile section: lab chips (`Name · City`, disabled when locked), locked banner, package checkboxes (name Arabic, `N tests · X SAR`, unavailable label; a selected-but-unavailable package can be unticked), test search (debounced 350 ms, min 2 chars, generation guard, results show price and `send-out`; tests covered by a selected package show `In package` and can't be added), selected singles as removable chips, home-collection toggle `Home sample collection (+100 SAR)` when the lab offers it, `Total: X SAR` (via `draftTotal`). Search results cleared when the lab changes.

- [ ] **Step 1: Section component** as described (Tailwind, existing visual style of the page's sections).

- [ ] **Step 2: Wire the page**
  - On mount: `getConsultationById(Number(consultationId))`. While loading, the lab area shows a small "Loading lab tests…" placeholder and the Issue button is disabled. On failure or non-B2C → legacy Algolia lab-tests section (unchanged code path). On B2C → load `getLabs()`, `getConsultationLabOrders(id)` (newest first), pick the first non-cancelled order; resolve its lab from the labs list or build `{ id: order.labId, name: order.lab?.name ?? "Lab", city: order.lab?.city, hasHomeCollection: false }`; `preloaded = draftFromOrder(order, lab)` (or `null` without an order); `draft = preloaded ?? emptyDraft()`; load panels for the draft's lab with `programOf(consultation)`; if a preloaded panel id is missing, reload panels without the program filter.
  - Lab change: set the draft, then load panels; apply the response only if the draft's lab id is still the same.
  - Issue guard: block with the existing error/message UI (`Add at least one item.`) when drugs, diagnoses and allergies are empty AND (`b2c ? !labSendDecision(...).send : selectedLabTests.length === 0`).
  - Confirm modal: for B2C pass `labSummary` lines: when locked `Lab order: already sent, unchanged`; else when sending: lab name, selected package names, singles not covered by packages, `Home collection` if on, `Total: X SAR`, plus `The current lab order will be cancelled.` / `The current lab order will be replaced.` per `notice`; when not sending and there is an unchanged preload: `Lab order: unchanged`.
  - Submit: legacy → `issueOrUpdatePrescription(id, drugs, diagnoses, allergies, selectedLabTests.map(id))`; B2C sending → `issueOrUpdatePrescription(id, drugs, diagnoses, allergies, singleIdsToSend(draft, panels), { labId: draft.lab.id, labPanelIds: draft.panelIds, homeCollection: draft.homeCollection })`; B2C not sending → `issueOrUpdatePrescription(id, drugs, diagnoses, allergies, null, null)`.
  - Success message: if `result.labOrderLocked === true && !draft.locked` → the alternate message from Global Constraints; else the existing message. Error → show `error.message`.

- [ ] **Step 3: Verify and commit**

Run: `npm run test:lab-draft && npm run lint && npm run build`
Expected: pass.

```bash
git add "src/app/chat/[consultationId]/prescription" src/app/chat/_presc-components/confirmationModal.tsx
git commit -m "feat(prescription): lab, packages and tests picker for women's and sexual health consultations"
```

---

### Task 4: Lab orders and women's health intake in the chat

**Files:**
- Create: `src/app/chat/_components/LabOrdersPanel.tsx`
- Modify: `src/app/chat/[consultationId]/page.tsx`

**Interfaces:**
- Consumes: Task 2 `getConsultationLabOrders`, `openLabResultFile`.
- Produces: in the patient-info button row, a `Lab Tests` button (always for B2C consultations — use `isB2cConsultation` — and whenever `labTestPDFUrls` exist) opening a modal (same modal style as "Obesity Survey") with `LabOrdersPanel`: per order the lab `Name · City`, status label (`awaiting_payment` → Awaiting patient payment, `paid` → Paid, `sent_to_lab` → Sent to lab, `results_ready` → Results ready, `completed` → Completed, `cancelled` → Cancelled), payment words (`due` → Awaiting patient payment, `paid` → Paid by patient, `waived` → Covered / waived; show `Covered by program` when `coveredByProgram`), `Home collection` when on, test names (service items excluded), and result files with an `Open` button (one at a time, inline error `Could not open the file.`); empty state `No lab orders for this consultation.`; legacy `labTestPDFUrls` listed as `Lab Test N` links (existing public links). Also a `Women's Health Intake (N)` button when `consultationInfo.womensHealthSurvey?.survey?.length > 0`, opening a modal that lists question/answer rows like the obesity survey modal.
- Support `?labs=1` on the chat URL: after the consultation loads, open the Lab Tests modal once (for future push deep links).

- [ ] **Step 1: Implement** the panel and the page changes, reusing the page's existing modal markup and button styles.

- [ ] **Step 2: Verify and commit**

Run: `npm run lint && npm run build`

```bash
git add src/app/chat
git commit -m "feat(chat): lab orders, result files and women's health intake in the consultation"
```

---

### Task 5: Full verification

- [ ] **Step 1:** `npm run lint` — no new errors.
- [ ] **Step 2:** `npm run test:lab-draft && npm run test:video-call` — pass.
- [ ] **Step 3:** `npm run build` — succeeds.
- [ ] **Step 4 (with the owner, test backend):** as the doctor `+966500000002`, open a women's health consultation → prescription page shows the lab picker; order a Raidx package + single + home collection; reopen → preloaded; a general consultation still shows the old lab-test search; the chat's Lab Tests modal shows the order and opens a result.
