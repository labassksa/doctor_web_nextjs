"use client";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Sidebar from "../../components/sidebar/sidebar";
import { acceptConsultation } from "../_controllers/doctorAcceptConsultation";
import { cancelAppointment, fetchBookingProfile, fetchDoctorAppointments, DoctorAppointment } from "./_controllers/appointments";

/* The scheduled-consultations view: what a doctor with a booking profile (Dr. Sara) works
   from instead of the shared feed. Arabic, RTL, Riyadh time. Refreshes every minute. */

const TZ = "Asia/Riyadh";
const AR = "ar-SA-u-ca-gregory-nu-latn";
const fmtDay = new Intl.DateTimeFormat(AR, { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
const fmtTime = new Intl.DateTimeFormat(AR, { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const ymd = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);

type Tab = "today" | "upcoming" | "past";

const statusPill = (a: DoctorAppointment) => {
  if (a.status === "CANCELLED") return { t: "ملغي", c: "bg-gray-100 text-gray-600" };
  if (a.status === "COMPLETED" || a.consultationStatus === "Closed") return { t: "مكتمل", c: "bg-gray-100 text-gray-700" };
  if (a.consultationStatus === "Open") return { t: "جارية", c: "bg-blue-100 text-blue-700" };
  if (a.consultationStatus === "Paid") return { t: "مدفوع، بانتظار البدء", c: "bg-green-100 text-green-700" };
  return { t: "مؤكد", c: "bg-green-100 text-green-700" };
};

const AppointmentsPage: React.FC = () => {
  const router = useRouter();
  const [items, setItems] = useState<DoctorAppointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("today");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [profileKey, setProfileKey] = useState<string | undefined>();

  const load = useCallback(async () => {
    try {
      const from = new Date(Date.now() - 30 * 86400000);
      const to = new Date(Date.now() + 60 * 86400000);
      setItems(await fetchDoctorAppointments(from, to));
      setError(null);
    } catch (e: any) {
      if (e?.response?.status === 401) router.push("/login");
      else setError("تعذّر تحميل المواعيد، حاولي مرة أخرى.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const token = localStorage.getItem("labass_doctor_token");
    if (!token) { router.push("/login"); return; }
    fetchBookingProfile().then((p) => setProfileKey(p.key));
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load, router]);

  const groups = useMemo(() => {
    const today = ymd(new Date());
    const now = Date.now();
    const active = items.filter((a) => a.status !== "CANCELLED");
    return {
      today: active.filter((a) => ymd(new Date(a.startAt)) === today),
      upcoming: active.filter((a) => ymd(new Date(a.startAt)) > today),
      past: items.filter((a) => new Date(a.endAt).getTime() < now && ymd(new Date(a.startAt)) !== today).reverse(),
    };
  }, [items]);

  const list = groups[tab];

  const open = async (a: DoctorAppointment) => {
    if (!a.consultationId) return;
    if (a.consultationStatus === "Paid") {
      setBusyId(a.id);
      try { await acceptConsultation(a.consultationId); } catch (e) { console.error(e); }
      setBusyId(null);
    }
    router.push(`/chat/${a.consultationId}`);
  };

  const cancel = async (a: DoctorAppointment) => {
    if (!window.confirm("إلغاء هذا الموعد؟ ستصل المريضة رسالة بالإلغاء.")) return;
    setBusyId(a.id);
    try { await cancelAppointment(a.id); await load(); } catch { setError("تعذّر إلغاء الموعد."); }
    setBusyId(null);
  };

  return (
    <div className="flex" dir="rtl">
      <Sidebar />
      <main className="flex-grow flex flex-col h-screen bg-custom-background">
        <div className="lg:hidden fixed top-0 right-0 left-0 bg-white border-b z-40 px-4 py-3 text-center font-bold text-gray-800">المواعيد</div>
        <div className="mt-16 lg:mt-0 px-4 lg:px-8 py-6 overflow-y-auto">
          <div className="hidden lg:flex items-baseline justify-between mb-4">
            <h1 className="text-2xl font-bold text-gray-800">المواعيد المجدولة</h1>
            {profileKey && <span className="text-xs text-gray-500">بتوقيت الرياض</span>}
          </div>

          <div className="flex gap-2 mb-5">
            {([["today", "اليوم"], ["upcoming", "القادمة"], ["past", "السابقة"]] as [Tab, string][]).map(([k, l]) => (
              <button key={k} onClick={() => setTab(k)} className={`px-4 py-2 rounded-full text-sm font-medium ${tab === k ? "bg-green-700 text-white" : "bg-white text-gray-600 border"}`}>
                {l} <span className="opacity-70">({groups[k].length})</span>
              </button>
            ))}
          </div>

          {error && <div className="mb-4 p-3 rounded-lg bg-red-50 text-red-700 text-sm">{error}</div>}

          {loading ? (
            <div className="border-t-transparent border-gray-500 animate-spin inline-block w-8 h-8 border-4 rounded-full" />
          ) : list.length === 0 ? (
            <div className="p-8 bg-white rounded-lg border text-center text-gray-500 text-sm">
              {tab === "today" ? "لا توجد مواعيد اليوم." : tab === "upcoming" ? "لا توجد مواعيد قادمة." : "لا توجد مواعيد سابقة."}
            </div>
          ) : (
            <div className="space-y-4">
              {list.map((a) => {
                const pill = statusPill(a);
                const start = new Date(a.startAt);
                const soon = Math.abs(start.getTime() - Date.now()) < 15 * 60000;
                return (
                  <div key={a.id} className={`p-5 border rounded-lg bg-white shadow-sm ${soon ? "ring-2 ring-custom-green" : ""}`}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="text-lg font-bold text-gray-900">{fmtTime.format(start)} <span className="text-sm font-normal text-gray-500">· {a.durationMin} دقيقة</span></div>
                        <div className="text-sm text-gray-600">{fmtDay.format(start)}</div>
                      </div>
                      <span className={`px-2 py-1 rounded-full text-xs font-medium ${pill.c}`}>{pill.t}</span>
                    </div>

                    <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-2 text-sm">
                      <div className="text-xs text-gray-500">المريضة: <span className="text-black text-sm font-medium">{a.patient?.name || "—"}</span></div>
                      <div className="text-xs text-gray-500">الجوال: {a.patient?.phoneNumber ? <a className="text-black text-sm" dir="ltr" href={`tel:${a.patient.phoneNumber}`}>{a.patient.phoneNumber}</a> : "—"}</div>
                      <div className="text-xs text-gray-500">المسار: <span className="text-black text-sm">{a.intake?.track || (a.consultationType === "womensHealth" ? "صحة المرأة" : a.consultationType)}</span></div>
                      <div className="text-xs text-gray-500">التقييم: <span className="text-black text-sm">{a.intake?.hasSurvey ? "مكتمل، يظهر في الاستشارة" : "لم يصل بعد"}</span></div>
                    </div>

                    {a.intake?.alerts && a.intake.alerts !== "لا يوجد" && (
                      <div className="mt-3 p-3 rounded-lg bg-orange-50 text-orange-800 text-sm"><b>تنبيهات سريرية:</b> {a.intake.alerts}</div>
                    )}
                    {a.notes && <div className="mt-2 text-xs text-gray-500">ملاحظة: {a.notes}</div>}

                    <div className="mt-4 flex flex-wrap gap-2">
                      {a.consultationId ? (
                        <button onClick={() => open(a)} disabled={busyId === a.id} className="px-4 py-2 bg-green-500 text-white rounded-full text-xs disabled:opacity-50">
                          {a.consultationStatus === "Paid" ? "بدء الاستشارة" : "فتح الاستشارة"}
                        </button>
                      ) : (
                        <span className="text-xs text-gray-400 self-center">تُفتح الاستشارة بعد تأكيد الدفع</span>
                      )}
                      {a.status === "CONFIRMED" && a.consultationStatus !== "Closed" && (
                        <button onClick={() => cancel(a)} disabled={busyId === a.id} className="px-4 py-2 bg-white border border-red-200 text-red-600 rounded-full text-xs disabled:opacity-50">إلغاء الموعد</button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default AppointmentsPage;
