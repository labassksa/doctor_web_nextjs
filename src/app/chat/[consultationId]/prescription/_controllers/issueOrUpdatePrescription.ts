import axios from "axios";

export interface PrescriptionLabPayload {
  labId: number;
  labPanelIds: number[];
  homeCollection: boolean;
}

export const issueOrUpdatePrescription = async (
  consultationId: number,
  drugs: any[],
  diagnoses: string[],
  allergies: string[],
  labTestsIds?: number[] | null,
  lab?: PrescriptionLabPayload | null,
) => {
  try {
    const token = localStorage.getItem("labass_doctor_token");
    if (!token) {
      throw new Error("No token found");
    }

    const body: Record<string, unknown> = { drugs, diagnoses, allergies };
    if (lab) {
      body.labId = lab.labId;
      body.labPanelIds = lab.labPanelIds;
      body.labTestsIds = labTestsIds ?? [];
      body.homeCollection = lab.homeCollection;
    } else if (labTestsIds) {
      body.labTestsIds = labTestsIds;
    }

    const response = await axios.post(
      `${process.env.NEXT_PUBLIC_API_URL}/consultations/${consultationId}/prescription`,
      body,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );

    return response.data; // Return the response data
  } catch (error: any) {
    if (error.response && error.response.status === 401) {
      throw new Error("Unauthorized: User not found."); // Throw an error that can be caught in the component
    }
    const serverMessage = error.response?.data?.message;
    if (serverMessage) {
      throw new Error(serverMessage);
    }
    console.error("Error issuing or updating prescription:", error);
    throw error; // Let other errors bubble up
  }
};
