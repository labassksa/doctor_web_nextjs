export interface LabSummary {
  id: number;
  name: string;
  city?: string | null;
  hasHomeCollection: boolean;
}

export interface LabTest {
  labTestId: number;
  testName: string;
  nameAr?: string | null;
  code?: string | null;
  patientPrice: number;
  sendOut?: boolean;
}

export interface LabPanel {
  id: number;
  name: string;
  nameAr: string;
  total: number;
  available: boolean;
  tests: LabTest[];
}

export interface LabOrderItem {
  labTestId: number | null;
  testName: string;
  code?: string | null;
  price: number;
  isService: boolean;
  panelId: number | null;
}

export interface ConsultationLabOrder {
  id: number;
  status: string;
  labId: number | null;
  labName?: string | null;
  labCity?: string | null;
  homeCollection: boolean;
  items: LabOrderItem[];
}

export interface LabDraft {
  lab: LabSummary | null;
  panelIds: number[];
  singles: LabTest[];
  homeCollection: boolean;
  locked: boolean;
  lockedReason: string | null;
}

// Loose shape of a consultation as returned by the API.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LooseConsultation = any;

const B2C = ["womensHealth", "sexualHealth"];
const THROUGH_ORG = "Through Organization Payment System";

export function emptyDraft(): LabDraft {
  return { lab: null, panelIds: [], singles: [], homeCollection: false, locked: false, lockedReason: null };
}

export function programOf(c: LooseConsultation): string | null {
  const bundle = c?.subscription?.bundle;
  const who = bundle?.whoSubscribes ?? null;
  if (bundle?.type && B2C.includes(bundle.type) && (who === null || who === "individual")) return bundle.type;
  if (c?.type && B2C.includes(c.type)) return c.type;
  return null;
}

export function isB2cConsultation(c: LooseConsultation): boolean {
  if (!c) return false;
  if (c.labConsultationType) return false;
  const orgType = (
    c.payment?.promotionalCode?.marketerProfile?.organization?.type ??
    c.promotionalCode?.marketerProfile?.organization?.type ??
    ""
  )
    .toString()
    .toLowerCase();
  if (orgType === "laboratory") return false;
  if (c.payment?.paymentMethod === THROUGH_ORG) return false;
  return programOf(c) !== null;
}

export function isEmptyDraft(d: LabDraft): boolean {
  return d.panelIds.length === 0 && d.singles.length === 0;
}

export function withLab(d: LabDraft, lab: LabSummary): LabDraft {
  if (d.locked) return d;
  if (d.lab?.id === lab.id) return d;
  return { ...emptyDraft(), lab, locked: d.locked, lockedReason: d.lockedReason };
}

export function togglePanel(d: LabDraft, panelId: number): LabDraft {
  if (d.locked) return d;
  const panelIds = d.panelIds.includes(panelId) ? d.panelIds.filter((id) => id !== panelId) : [...d.panelIds, panelId];
  return { ...d, panelIds };
}

export function addSingle(d: LabDraft, test: LabTest): LabDraft {
  if (d.locked) return d;
  if (d.singles.some((s) => s.labTestId === test.labTestId)) return d;
  return { ...d, singles: [...d.singles, test] };
}

export function removeSingle(d: LabDraft, labTestId: number): LabDraft {
  if (d.locked) return d;
  return { ...d, singles: d.singles.filter((s) => s.labTestId !== labTestId) };
}

export function withHomeCollection(d: LabDraft, on: boolean): LabDraft {
  if (d.locked) return d;
  return { ...d, homeCollection: on && !!d.lab?.hasHomeCollection };
}

function panelTestIds(d: LabDraft, panels: LabPanel[]): Set<number> {
  const ids = new Set<number>();
  for (const p of panels) {
    if (!d.panelIds.includes(p.id)) continue;
    for (const t of p.tests) ids.add(t.labTestId);
  }
  return ids;
}

export function coversTest(d: LabDraft, labTestId: number, panels: LabPanel[]): boolean {
  return panelTestIds(d, panels).has(labTestId);
}

export function singleIdsToSend(d: LabDraft, panels: LabPanel[]): number[] {
  const covered = panelTestIds(d, panels);
  return d.singles.map((s) => s.labTestId).filter((id) => !covered.has(id));
}

export function draftTotal(d: LabDraft, panels: LabPanel[]): number {
  const prices = new Map<number, number>();
  for (const p of panels.filter((p) => d.panelIds.includes(p.id))) {
    for (const t of p.tests) prices.set(t.labTestId, t.patientPrice);
  }
  for (const s of d.singles) if (!prices.has(s.labTestId)) prices.set(s.labTestId, s.patientPrice);
  return Math.round([...prices.values()].reduce((a, b) => a + b, 0) * 100) / 100;
}

export function isLockedOrder(o: ConsultationLabOrder): boolean {
  return o.status !== "awaiting_payment" && o.status !== "cancelled";
}

export function draftFromOrder(o: ConsultationLabOrder, lab: LabSummary | null): LabDraft {
  const locked = isLockedOrder(o);
  const panelIds: number[] = [];
  for (const i of o.items) {
    if (i.panelId !== null && !panelIds.includes(i.panelId)) panelIds.push(i.panelId);
  }
  const singles: LabTest[] = [];
  for (const i of o.items) {
    if (i.panelId === null && !i.isService && i.labTestId !== null) {
      singles.push({ labTestId: i.labTestId, testName: i.testName, code: i.code, patientPrice: i.price });
    }
  }
  return {
    lab,
    panelIds,
    singles,
    homeCollection: o.homeCollection,
    locked,
    lockedReason: locked
      ? `This order was already ${o.status === "paid" ? "paid" : "sent to the lab"}; its tests can no longer be changed.`
      : null,
  };
}

export function sameSelection(a: LabDraft, b: LabDraft): boolean {
  if (a.lab?.id !== b.lab?.id || a.homeCollection !== b.homeCollection) return false;
  if (a.panelIds.length !== b.panelIds.length || !a.panelIds.every((id) => b.panelIds.includes(id))) return false;
  if (a.singles.length !== b.singles.length) return false;
  return a.singles.every((s) => b.singles.some((o) => o.labTestId === s.labTestId));
}

export function labSendDecision(p: {
  b2c: boolean;
  draft: LabDraft;
  preloaded: LabDraft | null;
}): { send: boolean; notice: null | "cancel" | "replace" } {
  const { b2c, draft, preloaded } = p;
  if (!b2c || draft.locked || !draft.lab) return { send: false, notice: null };
  if (preloaded && sameSelection(preloaded, draft)) return { send: false, notice: null };
  const editablePreload = !!preloaded && !preloaded.locked && !isEmptyDraft(preloaded);
  if (isEmptyDraft(draft)) return editablePreload ? { send: true, notice: "cancel" } : { send: false, notice: null };
  if (editablePreload && preloaded!.lab?.id !== draft.lab.id) return { send: true, notice: "replace" };
  return { send: true, notice: null };
}
