"use client";
import React, { useEffect, useState } from "react";
import {
  getConsultationLabOrders,
  openLabResultFile,
  type ConsultationLabOrderView,
} from "../[consultationId]/prescription/_controllers/labs";

const STATUS_LABELS: Record<string, string> = {
  awaiting_payment: "Awaiting patient payment",
  paid: "Paid",
  sent_to_lab: "Sent to lab",
  results_ready: "Results ready",
  completed: "Completed",
  cancelled: "Cancelled",
};

const PAYMENT_LABELS: Record<string, string> = {
  due: "Awaiting patient payment",
  paid: "Paid by patient",
  waived: "Covered / waived",
};

interface Props {
  consultationId: number;
  legacyPdfUrls?: string[];
}

const LabOrdersPanel: React.FC<Props> = ({ consultationId, legacyPdfUrls }) => {
  const [orders, setOrders] = useState<ConsultationLabOrderView[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [openingKey, setOpeningKey] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setOrders(null);
    setLoadError(null);
    getConsultationLabOrders(consultationId)
      .then((o) => {
        if (!cancelled) setOrders(o);
      })
      .catch(() => {
        if (!cancelled) setLoadError("Could not load lab orders.");
      });
    return () => {
      cancelled = true;
    };
  }, [consultationId]);

  const handleOpen = async (orderId: number, resultId: number, fileName: string) => {
    if (openingKey) return;
    setOpeningKey(`${orderId}-${resultId}`);
    setFileError(null);
    try {
      await openLabResultFile(orderId, resultId, fileName);
    } catch (e: any) {
      setFileError(e?.message || "Could not open the file.");
    } finally {
      setOpeningKey(null);
    }
  };

  const legacy = legacyPdfUrls ?? [];

  return (
    <div className="space-y-3">
      {orders === null && !loadError && (
        <p className="text-sm text-gray-500 text-center py-4">Loading lab orders...</p>
      )}
      {loadError && <p className="text-sm text-red-600 text-center py-4">{loadError}</p>}
      {orders !== null && orders.length === 0 && legacy.length === 0 && (
        <p className="text-sm text-gray-500 text-center py-4">No lab orders for this consultation.</p>
      )}
      {fileError && <p className="text-sm text-red-600">{fileError}</p>}

      {(orders ?? []).map((order) => {
        const tests = order.items.filter((i) => !i.isService);
        const lab = [order.labName, order.labCity].filter(Boolean).join(" · ");
        return (
          <div key={order.id} className="border border-gray-200 rounded-lg p-4 bg-gray-50">
            <div className="flex flex-wrap justify-between gap-2 mb-2">
              <p className="text-sm font-medium text-gray-900">{lab || "Lab not specified"}</p>
              <span className="inline-block px-3 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-700">
                {STATUS_LABELS[order.status] ?? order.status}
              </span>
            </div>
            <div className="flex flex-wrap gap-2 mb-2 text-xs text-gray-600">
              {order.patientPayment && (
                <span>{PAYMENT_LABELS[order.patientPayment] ?? order.patientPayment}</span>
              )}
              {order.coveredByProgram && <span>Covered by program</span>}
              {order.homeCollection && <span>Home collection</span>}
            </div>
            {tests.length > 0 && (
              <ul className="list-disc list-inside text-sm text-gray-900 bg-white p-3 rounded border border-gray-100">
                {tests.map((t, idx) => (
                  <li key={`${t.labTestId ?? "x"}-${idx}`}>{t.testName}</li>
                ))}
              </ul>
            )}
            {order.results.length > 0 && (
              <div className="mt-3">
                <p className="text-xs text-gray-600 mb-1">Result files</p>
                <ul className="space-y-1">
                  {order.results.map((r) => (
                    <li
                      key={r.id}
                      className="flex justify-between items-center gap-2 bg-white p-2 rounded border border-gray-100"
                    >
                      <span className="text-sm text-gray-900 break-all">{r.fileName}</span>
                      <button
                        onClick={() => handleOpen(order.id, r.id, r.fileName)}
                        disabled={openingKey !== null}
                        className="bg-blue-500 hover:bg-blue-600 disabled:opacity-50 text-white text-xs py-1 px-3 rounded-md focus:outline-none"
                      >
                        {openingKey === `${order.id}-${r.id}` ? "Opening..." : "Open"}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        );
      })}

      {legacy.length > 0 && (
        <div className="border border-gray-200 rounded-lg p-4 bg-gray-50">
          <div className="flex flex-wrap gap-3">
            {legacy.map((url, idx) => (
              <a
                key={idx}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-500 hover:text-blue-700 text-sm underline"
              >
                Lab Test {idx + 1}
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default LabOrdersPanel;
