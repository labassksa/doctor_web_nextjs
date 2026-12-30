"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import TabComponent from "../../_presc-components/tabs";
import Title from "../../_presc-components/title";
import PatientInfo from "../../_presc-components/PatientInfo";
import ActionButton from "../../_presc-components/ActionButton";
import IssuePrescriptionButton from "../../_presc-components/IssuePrescriptionButton";
import DrugModal from "../../_presc-components/DrugModal";
import DiagnosisModal from "../../_presc-components/DiagnosisModal";
import Modal from "../../_presc-components/Modal";
import SearchBar from "../../_presc-components/searchbar";
import { DrugHit } from "../../../../utils/types/drugHit";
import { DiagnosisHit } from "../../../../utils/types/diagnosis";
import { issueOrUpdatePrescription } from "./_controllers/issueOrUpdatePrescription";
import ConfirmationModal from "../../_presc-components/confirmationModal";
import MessageModal from "./_components/messageModal";
import { LabTestHit } from "@/utils/types/labTestHit";
import LabOrderSection from "./_components/LabOrderSection";
import { getConsultationById } from "../../_controller/getConsultationById";
import { getLabCatalog, getLabPanels, getLabs, getConsultationLabOrders } from "./_controllers/labs";
import {
  LabDraft,
  LabPanel,
  LabSummary,
  draftFromOrder,
  draftTotal,
  emptyDraft,
  isB2cConsultation,
  labSendDecision,
  programOf,
  singleIdsToSend,
} from "@/utils/labDraft";

const LOCKED_NOT_KNOWN_MESSAGE =
  "The prescription was issued. The lab order was already paid or sent, so its tests were not changed.";

const CONSULTATION_TIMEOUT_MS = 10000;

const HOME_COLLECTION_FEE = 100;

const PrescriptionPage: React.FC = () => {
  const { consultationId } = useParams();
  const [openModal, setOpenModal] = useState<string | null>(null);
  const [confirmationModalOpen, setConfirmationModalOpen] = useState(false);
  const [selectedDrugs, setSelectedDrugs] = useState<DrugHit[]>([]);
  const [selectedAllergies, setSelectedAllergies] = useState<DrugHit[]>([]);
  const [selectedDiagnosis, setSelectedDiagnosis] = useState<DiagnosisHit[]>([]);
  const [selectedLabTests, setSelectedLabTests] = useState<LabTestHit[]>([]);
  const [currentSelection, setCurrentSelection] = useState<
    DrugHit | DiagnosisHit | LabTestHit | null 
  >(null);

  // State variables for loading, success, and error messages
  const [isLoading, setIsLoading] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  // Lab picker state (women's / sexual health B2C consultations only).
  const [labMode, setLabMode] = useState<"loading" | "legacy" | "b2c">("loading");
  const [program, setProgram] = useState<string | null>(null);
  const [labs, setLabs] = useState<LabSummary[]>([]);
  const [draft, setDraftState] = useState<LabDraft>(emptyDraft());
  const [preloaded, setPreloaded] = useState<LabDraft | null>(null);
  const [unpricedCount, setUnpricedCount] = useState(0);
  const [panels, setPanels] = useState<LabPanel[]>([]);
  const [panelsLoading, setPanelsLoading] = useState(false);
  const [labError, setLabError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNote, setRefreshNote] = useState<string | null>(null);
  const draftRef = useRef<LabDraft>(draft);

  const setDraft = useCallback((d: LabDraft) => {
    draftRef.current = d;
    setDraftState(d);
  }, []);

  const loadPanels = useCallback(
    async (lab: LabSummary, prog: string | null, requiredIds: number[]) => {
      setPanelsLoading(true);
      setLabError(null);
      try {
        let result = await getLabPanels(lab.id, prog);
        if (requiredIds.some((id) => !result.some((p) => p.id === id))) {
          result = await getLabPanels(lab.id, null);
        }
        // Stale-response guard: only apply if the lab is still the selected one.
        if (draftRef.current.lab?.id !== lab.id) return;
        setPanels(result);
      } catch {
        if (draftRef.current.lab?.id !== lab.id) return;
        setPanels([]);
        setLabError("Could not load this lab's packages.");
      } finally {
        if (draftRef.current.lab?.id === lab.id) setPanelsLoading(false);
      }
    },
    []
  );

  const programRef = useRef<string | null>(null);
  const preloadGen = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Loads labs + the newest live order, sets preloaded/draft and panels. Throws on failure.
  const preloadLabs = useCallback(
    async (prog: string | null) => {
      const id = Number(consultationId);
      const gen = ++preloadGen.current;
      const [labList, orders] = await Promise.all([getLabs(), getConsultationLabOrders(id)]);
      // Only the latest preload may apply state (and never after unmount).
      if (gen !== preloadGen.current || !mountedRef.current) return;
      const order = orders.find((o) => o.status !== "cancelled");
      let pre: LabDraft | null = null;
      if (order) {
        const lab: LabSummary | null =
          order.labId === null
            ? null
            : labList.find((l) => l.id === order.labId) ?? {
                id: order.labId,
                name: order.labName ?? "Lab",
                city: order.labCity ?? null,
                hasHomeCollection: false,
              };
        pre = draftFromOrder(order, lab);
      }
      const initial = pre ?? emptyDraft();
      setLabError(null);
      setLabs(labList);
      setPreloaded(pre);
      setUnpricedCount(order ? order.items.filter((i) => !i.isService).length : 0);
      setDraft(initial);
      setPanels([]);
      if (initial.lab) await loadPanels(initial.lab, prog, initial.panelIds);
      else setPanelsLoading(false);
    },
    [consultationId, loadPanels, setDraft]
  );

  const retryPreload = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await preloadLabs(programRef.current);
    } catch {
      setLabError("Could not load labs.");
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const id = Number(consultationId);
    (async () => {
      let consultation: any = null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        // Race against a timer; a late response after the timeout is ignored.
        consultation = await Promise.race([
          getConsultationById(id),
          new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), CONSULTATION_TIMEOUT_MS);
          }),
        ]);
      } catch {
        consultation = null;
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (cancelled) return;
      if (!consultation || consultation.error || !isB2cConsultation(consultation)) {
        setLabMode("legacy");
        return;
      }
      const prog = programOf(consultation);
      programRef.current = prog;
      setProgram(prog);
      setLabMode("b2c");
      setRefreshing(true);
      try {
        await preloadLabs(prog);
      } catch {
        if (cancelled) return;
        setLabError("Could not load labs.");
      } finally {
        if (!cancelled) setRefreshing(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [consultationId, preloadLabs]);

  const handleLabDraftChange = (next: LabDraft) => {
    const labChanged = next.lab?.id !== draftRef.current.lab?.id;
    setDraft(next);
    if (labChanged && next.lab) {
      setPanels([]);
      loadPanels(next.lab, program, []);
    }
  };

  const searchLabCatalog = useCallback((labId: number, q: string) => getLabCatalog(labId, q), []);

  const b2c = labMode === "b2c";
  const sendDecision = labSendDecision({ b2c, draft, preloaded });

  const buildLabSummary = (): string[] | undefined => {
    if (!b2c) return undefined;
    if (draft.locked) return ["Lab order: already sent, unchanged"];
    if (sendDecision.send && sendDecision.notice === "cancel") {
      return ["The current lab order will be cancelled."];
    }
    if (sendDecision.send) {
      return [
        draft.lab ? `Lab: ${draft.lab.name}` : "",
        ...panels.filter((p) => draft.panelIds.includes(p.id)).map((p) => `Package: ${p.nameAr || p.name}`),
        ...draft.singles
          .filter((t) => singleIdsToSend(draft, panels).includes(t.labTestId))
          .map((t) => `Test: ${t.testName}`),
        ...(draft.homeCollection ? ["Home collection"] : []),
        `Tests total: ${draftTotal(draft, panels)} SAR`,
        ...(draft.homeCollection ? [`Home collection: +${HOME_COLLECTION_FEE} SAR`] : []),
        ...(sendDecision.notice === "replace" ? ["The current lab order will be replaced."] : []),
      ].filter(Boolean);
    }
    return preloaded ? ["Lab order: unchanged"] : [];
  };
  const labSummary = buildLabSummary();

  const closeAllModals = () => setOpenModal(null);

  const openDrugModal = () => setOpenModal("drug");
  const openAllergyModal = () => setOpenModal("allergy");
  const openDiagnosisModal = () => setOpenModal("diagnosis");

  const handleSelect = (item: DrugHit | DiagnosisHit | LabTestHit) =>
    setCurrentSelection(item);

  const handleAddDrug = (drug: DrugHit) => {
    setSelectedDrugs([...selectedDrugs, drug]); // This now includes indications, dose, duration, etc.
    closeAllModals();
  };

  const handleConfirmPrescription = async () => {
    const drugs = selectedDrugs.map((drug) => ({
      drugName: drug["Trade Name"],
      activeIngredient: drug["Scientific Name"],
      strength: drug.Strength,
      pharmaceuticalForm: drug.PharmaceuticalForm,
      dose: drug.dose, // Use the dynamically entered dose from DrugModal
      doseUnit: drug.StrengthUnit, // Use the dynamically entered unit from DrugModal
      registrationNo: drug.RegisterNumber,
      route: drug.AdministrationRoute, // Use the dynamically entered route from DrugModal
      frequency: drug.frequency, // Use the dynamically entered frequency from DrugModal
      indications: drug.indications, // Use the dynamically entered indications from DrugModal
      duration: drug.duration, // Use the dynamically entered duration from DrugModal
      durationUnit: drug.durationUnit, // Use the dynamically entered duration unit from DrugModal
      prn: drug.prn, // Use the dynamically entered prn from DrugModal
    }));

    const diagnoses = selectedDiagnosis.map(
      (diagnosis) => diagnosis.ascii_desc
    );
    const allergies = selectedAllergies.map((allergy) => allergy["Trade Name"]);
    const labTestsIds = selectedLabTests.map((labTest)=> labTest.id);
    const decision = labSendDecision({ b2c, draft, preloaded });
    // Start loading
    setIsLoading(true);
    // Clear previous messages
    setSuccessMessage("");
    setErrorMessage("");

    try {
      const result = !b2c
        ? await issueOrUpdatePrescription(
            Number(consultationId),
            drugs,
            diagnoses,
            allergies,
            labTestsIds
          )
        : decision.send && draft.lab
        ? await issueOrUpdatePrescription(
            Number(consultationId),
            drugs,
            diagnoses,
            allergies,
            singleIdsToSend(draft, panels),
            {
              labId: draft.lab.id,
              labPanelIds: draft.panelIds,
              homeCollection: draft.homeCollection,
            }
          )
        : await issueOrUpdatePrescription(
            Number(consultationId),
            drugs,
            diagnoses,
            allergies,
            null,
            null
          );
      console.log("Prescription result:", result);
      // Set success message
      if (b2c) {
        const sent = decision.send;
        setRefreshing(true);
        setRefreshNote(null);
        try {
          await preloadLabs(programRef.current);
        } catch {
          if (sent) {
            const wasEmpty = draft.panelIds.length === 0 && draft.singles.length === 0;
            const after: LabDraft = result?.labOrderLocked
              ? { ...draft, locked: true, lockedReason: "This order was already paid or sent to the lab; its tests can no longer be changed." }
              : draft;
            setPreloaded(wasEmpty ? null : after);
            setDraft(after);
          }
          setRefreshNote("Could not refresh the lab order; reopen the page before changing it again.");
        } finally {
          setRefreshing(false);
        }
      }
      if (b2c && result?.labOrderLocked === true && !draft.locked) {
        setSuccessMessage(LOCKED_NOT_KNOWN_MESSAGE);
      } else {
        setSuccessMessage("The prescription is issued and sent to the patient");
      }
    } catch (error: any) {
      console.error("Error issuing prescription:", error);
      // Set error message
      setErrorMessage(
        b2c
          ? error?.message ?? String(error)
          : `Error issuing/updating the prescription: ${error}`
      );
    } finally {
      // Stop loading
      setIsLoading(false);
      // Close confirmation modal
      setConfirmationModalOpen(false);
    }
  };

  const handleAddDiagnosis = (diagnosis: DiagnosisHit) => {
    setSelectedDiagnosis([...selectedDiagnosis, diagnosis]);
    closeAllModals();
  };

  const handleAddAllergy = (allergy: DrugHit) => {
    setSelectedAllergies([...selectedAllergies, allergy]);
    closeAllModals();
  };

  const handleAddLabTest = (labtest: LabTestHit) => {
    setSelectedLabTests([...selectedLabTests, labtest]);
    closeAllModals();
  };

  const handleAdd = () => {
    if (currentSelection) {
      if (openModal === "drug") {
        handleAddDrug(currentSelection as DrugHit);
      } else if (openModal === "allergy") {
        handleAddAllergy(currentSelection as DrugHit);
      } else if (openModal === "diagnosis") {
        handleAddDiagnosis(currentSelection as DiagnosisHit);
      } else if (openModal === "labTests") {
        handleAddLabTest(currentSelection as LabTestHit);
      }
      setCurrentSelection(null);
    }
  };

  const handleRemoveDrug = (index: number) => {
    const updatedDrugs = [...selectedDrugs];
    updatedDrugs.splice(index, 1);
    setSelectedDrugs(updatedDrugs);
  };

  const handleRemoveAllergy = (index: number) => {
    const updatedAllergies = [...selectedAllergies];
    updatedAllergies.splice(index, 1);
    setSelectedAllergies(updatedAllergies);
  };

  const handleRemoveDiagnosis = (index: number) => {
    const updatedDiagnosis = [...selectedDiagnosis];
    updatedDiagnosis.splice(index, 1);
    setSelectedDiagnosis(updatedDiagnosis);
  };

  const handleRemoveLabTest = (index: number) => {
    const updatedLabTests = [...selectedLabTests];
    updatedLabTests.splice(index, 1);
    setSelectedLabTests(updatedLabTests);
  };

  // Open the confirmation modal
  const handleOpenConfirmationModal = () => {
    if (labMode === "loading" || (b2c && (panelsLoading || refreshing))) return;
    const nothingElse =
      selectedDrugs.length === 0 &&
      selectedDiagnosis.length === 0 &&
      selectedAllergies.length === 0;
    const noLab = b2c ? !sendDecision.send : selectedLabTests.length === 0;
    if (nothingElse && noLab) {
      setErrorMessage("Add at least one item.");
      return;
    }
    setConfirmationModalOpen(true);
  };

  return (
    <div className="pt-20 flex-grow p-4 sm:p-6 lg:p-8 text-black relative">
      <TabComponent />
      <Title />
      {/* <PatientInfo /> */}

      {/* Drug Section */}
      <ActionButton label="Drugs" onClick={openDrugModal} />
      {selectedDrugs.map((drug, index) => (
        <div
          key={index}
          className="p-2 border rounded mt-2 text-black flex justify-between items-center text-sm sm:text-base"
        >
          <span className="flex-grow break-words">{`${drug["Scientific Name"]} (${drug["Trade Name"]}) - ROUTE: ${drug.AdministrationRoute} STRENGTHUNIT: ${drug.StrengthUnit}`}</span>
          <button
            onClick={() => handleRemoveDrug(index)}
            className="text-red-500 ml-4 flex-shrink-0"
          >
            &times;
          </button>
        </div>
      ))}

      {/* Allergy Section */}
      <ActionButton label="Allergies" onClick={openAllergyModal} />
      {selectedAllergies.map((allergy, index) => (
        <div
          key={index}
          className="p-2 border rounded mt-2 text-black flex justify-between items-center text-sm sm:text-base"
        >
          <span className="flex-grow break-words">{`${allergy.TradeName} - ${allergy.Strength} ${allergy.StrengthUnit}`}</span>
          <button
            onClick={() => handleRemoveAllergy(index)}
            className="text-red-500 ml-4 flex-shrink-0"
          >
            &times;
          </button>
        </div>
      ))}

      {/* Diagnosis Section */}
      <ActionButton label="Diagnosis" onClick={openDiagnosisModal} />
      {selectedDiagnosis.map((diagnosis, index) => (
        <div
          key={index}
          className="p-2 border rounded mt-2 text-black flex justify-between items-center text-sm sm:text-base"
        >
          <span className="flex-grow break-words">{`${diagnosis.ascii_desc} (${diagnosis.ascii_short_desc})`}</span>
          <button
            onClick={() => handleRemoveDiagnosis(index)}
            className="text-red-500 ml-4 flex-shrink-0"
          >
            &times;
          </button>
        </div>
      ))}

      {labMode === "loading" && (
        <p className="mt-6 text-sm text-gray-500">Loading lab tests…</p>
      )}
      {b2c && (
        <LabOrderSection
          draft={draft}
          onChange={handleLabDraftChange}
          labs={labs}
          panels={panels}
          loading={panelsLoading}
          preloading={refreshing}
          preloadedUnpriced={!!preloaded && preloaded.lab === null}
          preloadedCount={unpricedCount}
          error={labError}
          search={searchLabCatalog}
          onRetry={retryPreload}
        />
      )}
      {b2c && refreshNote && (
        <p className="mt-2 text-sm text-amber-700">{refreshNote}</p>
      )}
      {labMode === "legacy" && (
        <>
      {/* Lab Tests Section */}
      <ActionButton label="Lab Tests" onClick={() => setOpenModal("labTests")} />
      {selectedLabTests.map((labTest, index) => (
        <div
          key={index}
          className="p-2 border rounded mt-2 text-black flex justify-between items-center text-sm sm:text-base"
        >
          <span className="flex-grow break-words">{labTest.test_name} - {labTest.code}</span>
          <button
        onClick={() => handleRemoveLabTest(index)}
        className="text-red-500 ml-4 flex-shrink-0"
          >
        &times;
          </button>
        </div>
      ))}
      <Modal
        isOpen={openModal === "labTests"}
        onClose={closeAllModals}
        title="Add Lab Tests"
        onAdd={handleAdd}
      >
        <SearchBar
          placeholder="Search for a lab test..."
          onSelect={handleSelect}
          selectedItem={currentSelection}
          indexName="lab-tests"
        />
      </Modal>
        </>
      )}

      <IssuePrescriptionButton
        onClick={handleOpenConfirmationModal}
        disabled={labMode === "loading" || (b2c && (panelsLoading || refreshing))}
      />

      {/* New Confirmation Modal */}
      <ConfirmationModal
        isOpen={confirmationModalOpen}
        onClose={() => setConfirmationModalOpen(false)}
        onConfirm={handleConfirmPrescription}
        selectedDrugs={selectedDrugs}
        selectedAllergies={selectedAllergies}
        selectedDiagnosis={selectedDiagnosis}
        selectedLabTests={selectedLabTests}
        labSummary={labSummary}
      />

      {/* Modals */}
      <DrugModal
        isOpen={openModal === "drug"}
        onClose={closeAllModals}
        onAdd={handleAddDrug}
      />

      <DiagnosisModal
        isOpen={openModal === "diagnosis"}
        onClose={closeAllModals}
        onAdd={handleAddDiagnosis}
      />

      <Modal
        isOpen={openModal === "allergy"}
        onClose={closeAllModals}
        title="Add Allergies"
        onAdd={handleAdd}
      >
        <SearchBar
          placeholder="Search for an allergy..."
          onSelect={handleSelect}
          selectedItem={currentSelection}
          indexName="allergies"
        />
      </Modal>

      {/* Render Loading Indicator */}
      {isLoading && (
        <div className="fixed inset-0 flex items-center justify-center bg-black bg-opacity-50 z-50">
          <div className="text-white text-xl">issuing prescription ...</div>
        </div>
      )}

      {/* Render Success or Error Message Modal */}
      {(successMessage || errorMessage) && (
        <MessageModal
          isOpen={true}
          onClose={() => {
            setSuccessMessage("");
            setErrorMessage("");
          }}
          message={successMessage || errorMessage}
          isSuccess={!!successMessage}
        />
      )}
    </div>
  );
};

export default PrescriptionPage;
