import axios from "axios";

/* Scheduled consultations for doctors who work from a calendar (e.g. Dr. Sara).
   Backend: GET /doctor/booking-profile, GET /doctor/appointments, POST /appointments/:id/cancel. */

export interface BookingProfile {
  scheduled: boolean;
  key?: string;
  timezone?: string;
  durationMin?: number;
  followUpDurationMin?: number;
  onlineBookingEnabled?: boolean;
}

export interface DoctorAppointment {
  id: number;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED" | "NO_SHOW";
  startAt: string;
  endAt: string;
  durationMin: number;
  bookingKey: string;
  consultationType: string;
  consultationId: number | null;
  subscriptionId: number | null;
  rescheduleCount: number;
  notes: string | null;
  consultationStatus: string | null;
  patient?: { id: number; name: string; phoneNumber?: string };
  intake?: { track?: string; alerts?: string; hasSurvey: boolean };
}

const SCHEDULED_FLAG = "labass_doctor_scheduled";

const auth = () => {
  const token = localStorage.getItem("labass_doctor_token");
  if (!token) throw new Error("No token found");
  return { headers: { Authorization: `Bearer ${token}` } };
};

/** Cached per browser so the sidebar can switch without a request on every render. */
export const readScheduledFlag = (): boolean | null => {
  try {
    const v = localStorage.getItem(SCHEDULED_FLAG);
    return v === null ? null : v === "1";
  } catch {
    return null;
  }
};

export const fetchBookingProfile = async (): Promise<BookingProfile> => {
  try {
    const { data } = await axios.get(`${process.env.NEXT_PUBLIC_API_URL}/doctor/booking-profile`, auth());
    const profile: BookingProfile = data?.data ?? { scheduled: false };
    try { localStorage.setItem(SCHEDULED_FLAG, profile.scheduled ? "1" : "0"); } catch { /* ignore */ }
    return profile;
  } catch (error) {
    console.error("Error fetching booking profile:", error);
    return { scheduled: readScheduledFlag() === true };
  }
};

export const fetchDoctorAppointments = async (from: Date, to: Date): Promise<DoctorAppointment[]> => {
  const { data } = await axios.get(
    `${process.env.NEXT_PUBLIC_API_URL}/doctor/appointments?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`,
    auth()
  );
  return Array.isArray(data?.data) ? data.data : [];
};

export const cancelAppointment = async (id: number): Promise<void> => {
  await axios.post(`${process.env.NEXT_PUBLIC_API_URL}/appointments/${id}/cancel`, {}, auth());
};
