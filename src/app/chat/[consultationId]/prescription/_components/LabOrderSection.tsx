"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  LabDraft,
  LabPanel,
  LabSummary,
  LabTest,
  addSingle,
  coversTest,
  draftTotal,
  removeSingle,
  togglePanel,
  withHomeCollection,
  withLab,
} from "@/utils/labDraft";

interface LabOrderSectionProps {
  draft: LabDraft;
  onChange: (draft: LabDraft) => void;
  labs: LabSummary[];
  panels: LabPanel[];
  loading: boolean;
  preloading?: boolean;
  preloadedUnpriced?: boolean;
  preloadedCount?: number;
  error: string | null;
  search: (labId: number, q: string) => Promise<LabTest[]>;
  onRetry?: () => void;
}

const HOME_COLLECTION_FEE = 100;

const LabOrderSection: React.FC<LabOrderSectionProps> = ({
  draft,
  onChange,
  labs,
  panels,
  loading,
  preloading = false,
  preloadedUnpriced = false,
  preloadedCount = 0,
  error,
  search,
  onRetry,
}) => {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<LabTest[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const generation = useRef(0);
  const labId = draft.lab?.id ?? null;

  // Clear search when the lab changes.
  useEffect(() => {
    generation.current += 1;
    setQuery("");
    setResults([]);
    setSearching(false);
    setSearchError(null);
  }, [labId]);

  useEffect(() => {
    const q = query.trim();
    const gen = ++generation.current;
    if (labId === null || draft.locked || q.length < 2) {
      setResults([]);
      setSearching(false);
      setSearchError(null);
      return;
    }
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const found = await search(labId, q);
        if (gen !== generation.current) return;
        setResults(found);
        setSearchError(null);
      } catch {
        if (gen !== generation.current) return;
        setResults([]);
        setSearchError("Could not search tests.");
      } finally {
        if (gen === generation.current) setSearching(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [query, labId, draft.locked, search]);

  const total = draftTotal(draft, panels);
  const chip = (selected: boolean) =>
    `px-3 py-1 rounded-full border text-sm ${
      selected ? "bg-green-500 text-white border-green-500" : "bg-white text-black border-gray-300"
    } ${draft.locked ? "opacity-60 cursor-not-allowed" : ""}`;

  return (
    <div className="mt-6 p-3 border rounded">
      <h3 className="font-semibold mb-2">Lab Tests</h3>

      {draft.locked && (
        <div className="p-2 mb-3 rounded bg-amber-50 border border-amber-300 text-sm">
          {draft.lockedReason ?? "This lab order can no longer be changed."}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {labs.map((lab) => (
          <button
            key={lab.id}
            type="button"
            disabled={draft.locked}
            onClick={() => onChange(withLab(draft, lab))}
            className={chip(draft.lab?.id === lab.id)}
          >
            {lab.city ? `${lab.name} · ${lab.city}` : lab.name}
          </button>
        ))}
        {labs.length === 0 && (
          <p className="text-sm text-gray-500">{preloading ? "Loading lab tests…" : "No labs available."}</p>
        )}
      </div>

      {preloadedUnpriced && !draft.lab && (
        <p className="mt-2 text-sm text-gray-600">
          Current order: {preloadedCount} tests, no lab chosen. Choosing a lab will replace it.
        </p>
      )}

      {error && !draft.lab && (
        <div className="mt-3 flex items-center gap-3">
          <p className="text-sm text-red-600">{error}</p>
          {onRetry && (
            <button type="button" onClick={onRetry} disabled={preloading} className="px-3 py-1 rounded border text-sm">
              Retry
            </button>
          )}
        </div>
      )}

      {draft.lab && (
        <div className="mt-4">
          {loading && <p className="text-sm text-gray-500">Loading packages…</p>}
          {error && <p className="text-sm text-red-600">{error}</p>}

          {panels.length > 0 && (
            <div className="mb-4">
              <h4 className="text-sm font-semibold mb-1">Packages</h4>
              {panels.map((p) => {
                const checked = draft.panelIds.includes(p.id);
                const disabled = draft.locked || (!p.available && !checked);
                return (
                  <label
                    key={p.id}
                    className={`flex items-center gap-2 py-1 text-sm ${disabled ? "opacity-60" : ""}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={disabled}
                      onChange={() => onChange(togglePanel(draft, p.id))}
                    />
                    <span className="flex-grow">
                      <span dir="auto">{p.nameAr || p.name}</span>
                      <span className="text-gray-500">
                        {" "}
                        {p.tests.length} tests · {p.total} SAR
                      </span>
                      {!p.available && <span className="text-red-600"> Unavailable at this lab</span>}
                    </span>
                  </label>
                );
              })}
            </div>
          )}

          {!draft.locked && (
            <div className="mb-3">
              <h4 className="text-sm font-semibold mb-1">Single tests</h4>
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search this lab's tests..."
                className="w-full p-2 border rounded text-sm"
              />
              {searching && <p className="text-xs text-gray-500 mt-1">Searching…</p>}
              {searchError && <p className="text-xs text-red-600 mt-1">{searchError}</p>}
              {results.length > 0 && (
                <ul className="border rounded mt-1 max-h-60 overflow-y-auto">
                  {results.map((t) => {
                    const covered = coversTest(draft, t.labTestId, panels);
                    const added = draft.singles.some((s) => s.labTestId === t.labTestId);
                    const disabled = covered || added;
                    return (
                      <li key={t.labTestId}>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => onChange(addSingle(draft, t))}
                          className={`w-full text-left px-2 py-1 text-sm flex justify-between gap-2 ${
                            disabled ? "opacity-60 cursor-not-allowed" : "hover:bg-gray-100"
                          }`}
                        >
                          <span>
                            {t.testName}
                            {t.sendOut && <span className="text-gray-500"> · send-out</span>}
                          </span>
                          <span className="text-gray-600 flex-shrink-0">
                            {covered ? "In package" : added ? "Added" : `${t.patientPrice} SAR`}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {draft.singles.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-3">
              {draft.singles.map((s) => (
                <span key={s.labTestId} className="px-2 py-1 rounded-full bg-gray-100 text-sm flex items-center">
                  {s.testName}
                  {!draft.locked && (
                    <button
                      type="button"
                      aria-label={`Remove ${s.testName}`}
                      className="text-red-500 ml-2"
                      onClick={() => onChange(removeSingle(draft, s.labTestId))}
                    >
                      &times;
                    </button>
                  )}
                </span>
              ))}
            </div>
          )}

          {draft.lab.hasHomeCollection && (
            <label className="flex items-center gap-2 text-sm mb-2">
              <input
                type="checkbox"
                checked={draft.homeCollection}
                disabled={draft.locked}
                onChange={(e) => onChange(withHomeCollection(draft, e.target.checked))}
              />
              Home sample collection (+100 SAR)
            </label>
          )}

          <p className="text-sm font-semibold">Tests total: {total} SAR</p>
          {draft.homeCollection && (
            <p className="text-sm font-semibold">Home collection: +{HOME_COLLECTION_FEE} SAR</p>
          )}
        </div>
      )}
    </div>
  );
};

export default LabOrderSection;
