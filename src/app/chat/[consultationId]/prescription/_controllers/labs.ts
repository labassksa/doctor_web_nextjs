import axios from "axios";
import type { ConsultationLabOrder, LabPanel, LabSummary, LabTest } from "@/utils/labDraft";

export interface LabResultMeta {
  id: number;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
}

export interface ConsultationLabOrderView extends ConsultationLabOrder {
  createdAt: string;
  patientAmount: number;
  patientPayment: string | null;
  coveredByProgram: boolean;
  results: LabResultMeta[];
}

const baseUrl = () => process.env.NEXT_PUBLIC_API_URL;

const authHeaders = () => {
  const token = localStorage.getItem("labass_doctor_token");
  if (!token) throw new Error("No token found");
  return { Authorization: `Bearer ${token}` };
};

const toTest = (t: any): LabTest => ({
  labTestId: Number(t.labTestId),
  testName: t.testName,
  nameAr: t.nameAr ?? null,
  code: t.code ?? null,
  patientPrice: Number(t.patientPrice),
  sendOut: t.sendOut,
});

export const getLabs = async (): Promise<LabSummary[]> => {
  const res = await axios.get(`${baseUrl()}/lab-orders/labs`, { headers: authHeaders() });
  return (res.data?.data ?? []).map((l: any) => ({
    id: l.id,
    name: l.name,
    city: l.city ?? null,
    hasHomeCollection: !!l.hasHomeCollection,
  }));
};

export const getLabCatalog = async (labId: number, q: string): Promise<LabTest[]> => {
  const res = await axios.get(`${baseUrl()}/labs/${labId}/catalog`, {
    headers: authHeaders(),
    params: { q, limit: 50 },
  });
  return (res.data?.data ?? []).map(toTest);
};

export const getLabPanels = async (labId: number, program?: string | null): Promise<LabPanel[]> => {
  const res = await axios.get(`${baseUrl()}/labs/${labId}/panels`, {
    headers: authHeaders(),
    params: program ? { program } : {},
  });
  return (res.data?.data ?? []).map((p: any) => ({
    id: p.id,
    name: p.name,
    nameAr: p.nameAr,
    total: Number(p.total),
    available: !!p.available,
    tests: (p.tests ?? []).map(toTest),
  }));
};

export const getConsultationLabOrders = async (consultationId: number): Promise<ConsultationLabOrderView[]> => {
  const res = await axios.get(`${baseUrl()}/consultations/${consultationId}/lab-orders`, {
    headers: authHeaders(),
  });
  return (res.data?.data ?? []).map((o: any): ConsultationLabOrderView => ({
    id: o.id,
    status: o.status,
    labId: o.labId ?? null,
    labName: o.lab?.name ?? null,
    labCity: o.lab?.city ?? null,
    homeCollection: !!o.homeCollection,
    items: (o.items ?? []).map((i: any) => ({
      labTestId: i.labTestId ?? null,
      testName: i.testName,
      code: i.code ?? null,
      price: Number(i.price),
      isService: !!i.isService,
      panelId: i.panelId ?? null,
    })),
    createdAt: o.createdAt,
    patientAmount: Number(o.patientAmount),
    patientPayment: o.patientPayment ?? null,
    coveredByProgram: !!o.coveredByProgram,
    results: o.results ?? [],
  }));
};

export const labResultUrl = (orderId: number, resultId: number): string =>
  `${baseUrl()}/lab-orders/${orderId}/results/${resultId}`;

export const openLabResultFile = async (orderId: number, resultId: number, fileName: string): Promise<void> => {
  try {
    const res = await axios.get(labResultUrl(orderId, resultId), {
      headers: authHeaders(),
      responseType: "blob",
    });
    const url = URL.createObjectURL(res.data);
    const win = window.open(url, "_blank");
    if (!win) {
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch {
    throw new Error("Could not open the file.");
  }
};
