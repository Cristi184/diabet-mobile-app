import React, {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { AppState } from "react-native";

import { useAuth } from "@/contexts/auth";
import {
    aiChatAPI,
    careRelationAPI,
    chatAPI,
    directMessageAPI,
    getUserProfile,
    glucoseAPI,
    labsAPI,
    mealsAPI,
    treatmentAPI,
    treatmentItemAPI,
    treatmentPlanAPI,
} from "@/lib/api";
import {
    getNotificationPrefs,
    notifyCareTeamChanged,
    notifyDoctorMessage,
    notifyTreatmentChanged,
    scheduleAfterMealReminder,
    syncTreatmentDoseReminders,
} from "@/lib/notifications";
import { addSimpleraGlucoseIngestListener } from "@/lib/simplera-listener";
import { supabase } from "@/lib/supabase";
import * as FileSystem from "expo-file-system/legacy";

export type GlucoseUnit = "mg/dL" | "mmol/L";

export type MealTag = "Fasting" | "Before meal" | "After meal" | "Bedtime";

export type GlucoseEntry = {
  id: string;
  /** Stored internally in mg/dL for easy comparison/averages. */
  valueMgDl: number;
  timestamp: number;
  meal?: MealTag;
  note?: string;
};

export type MealEntry = {
  id: string;
  name: string;
  carbsG: number;
  proteinG?: number;
  fatG?: number;
  calories?: number;
  timestamp: number;
  note?: string;
  photoUrl?: string;
};

export type LabEntry = {
  id: string;
  testName: string;
  value: string;
  timestamp: number;
  notes?: string;
};

export type TreatmentType = "insulin" | "medication";
export type InsulinType = "basal" | "rapid";

export type TreatmentEntry = {
  id: string;
  treatmentType: TreatmentType;
  insulinType?: InsulinType;
  medicationName?: string;
  dose: number;
  doseUnit: "U" | "mg";
  timestamp: number;
  notes?: string;
};

export type GlycemicTargets = {
  glucoseMinMgDl: number;
  glucoseMaxMgDl: number;
};

export type TreatmentPlanItem = {
  id: string;
  type: "insulin" | "medication" | "other";
  name: string;
  dosage: string;
  frequency: string;
  timeOfDay?: string;
  instructions?: string;
};

export type TreatmentPlan = {
  id: string;
  title: string;
  startDate: number;
  notes?: string;
  isActive: boolean;
};

export type PatientProfile = {
  fullName: string;
  email?: string;
  diabetesType?: "prediabetes" | "type1" | "type2" | "";
  age?: number;
  weightKg?: number;
};

export type CareTeamMember = {
  id: string;
  relationId: string;
  relationType: "doctor" | "nutritionist" | "family";
  name: string;
  role: "Doctor" | "Nurse" | "Dietitian" | "Educator";
  organization?: string;
  phone?: string;
  email?: string;
};

export type DoctorMessage = {
  id: string;
  from: "patient" | "doctor";
  text: string;
  timestamp: number;
  read: boolean;
};

export type DoctorConversation = {
  doctorId: string;
  doctorName: string;
  messages: DoctorMessage[];
};

export type AIMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: number;
};

type AppStore = {
  isHydrating: boolean;
  hydrationError: string | null;

  unit: GlucoseUnit;
  setUnit: (unit: GlucoseUnit) => void;

  glucoseTargets: GlycemicTargets;
  setGlucoseTargets: (targets: GlycemicTargets) => void;

  profile: PatientProfile;
  updateProfile: (patch: Partial<PatientProfile>) => void;

  entries: GlucoseEntry[];
  addEntry: (input: {
    value: number;
    unit: GlucoseUnit;
    meal?: MealTag;
    note?: string;
    /** Optional timestamp (ms). If omitted, uses "now". */
    timestamp?: number;
  }) => Promise<void>;
  removeEntry: (id: string) => Promise<void>;

  meals: MealEntry[];
  addMeal: (input: {
    name: string;
    carbsG: number;
    proteinG?: number;
    fatG?: number;
    calories?: number;
    note?: string;
    /** Optional timestamp (ms). If omitted, uses "now". */
    timestamp?: number;
    photoUrl?: string | null;
  }) => Promise<void>;
  removeMeal: (id: string) => Promise<void>;

  labs: LabEntry[];
  addLab: (input: {
    testName: string;
    value: string;
    notes?: string;
    /** Optional timestamp (ms). If omitted, uses "now". */
    timestamp?: number;
    photoUrl?: string | null;
    photoUrls?: string[] | null;
  }) => Promise<void>;
  removeLab: (id: string) => Promise<void>;

  treatments: TreatmentEntry[];
  addTreatment: (
    input: Omit<TreatmentEntry, "id" | "timestamp"> & { timestamp?: number },
  ) => Promise<void>;
  removeTreatment: (id: string) => Promise<void>;

  activePlan: TreatmentPlan | null;
  planItems: TreatmentPlanItem[];
  planItemHistory: Array<TreatmentPlanItem & { deletedAt: number }>;
  updatePlanItem: (
    itemId: string,
    payload: Partial<
      Pick<
        TreatmentPlanItem,
        "type" | "name" | "dosage" | "frequency" | "timeOfDay" | "instructions"
      >
    >,
  ) => Promise<void>;
  addPlanItem: (
    planId: string,
    payload: Omit<TreatmentPlanItem, "id">,
  ) => Promise<void>;
  deletePlanItem: (itemId: string) => Promise<void>;
  loadPlanItemHistory: () => Promise<void>;

  careTeam: CareTeamMember[];
  removeCareTeamRelation: (relationId: string) => Promise<void>;

  doctorConversations: DoctorConversation[];
  doctorUnreadCounts: Record<string, number>;
  loadDoctorConversation: (doctorId: string) => Promise<void>;
  sendDoctorMessage: (doctorId: string, text: string) => Promise<void>;
  markDoctorMessagesRead: (doctorId: string) => Promise<void>;
  unreadDoctorMessages: number; // total across all doctors

  aiMessages: AIMessage[];
  aiHasMore: boolean;
  aiLoadingMore: boolean;
  loadMoreAiMessages: () => Promise<void>;
  sendAiMessage: (text: string, imageUri?: string | null) => Promise<void>;
};

const AppStoreContext = createContext<AppStore | null>(null);

function mgDlFromValue(value: number, unit: GlucoseUnit) {
  return unit === "mg/dL" ? value : Math.round(value * 18);
}

function makeId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

// Note: demo seed data removed; app shows only backend data (or empty state).

export function AppStoreProvider({ children }: { children: React.ReactNode }) {
  const { user, role } = useAuth();
  const [unit, setUnit] = useState<GlucoseUnit>("mg/dL");
  const [glucoseTargets, setGlucoseTargets] = useState<GlycemicTargets>({
    glucoseMinMgDl: 70,
    glucoseMaxMgDl: 180,
  });
  // No dummy data: show only backend data (or empty states) for a real patient experience.
  const [profile, setProfile] = useState<PatientProfile>({
    fullName: "",
    email: "",
    diabetesType: "",
    age: undefined,
    weightKg: undefined,
  });
  const [entries, setEntries] = useState<GlucoseEntry[]>([]);
  const [meals, setMeals] = useState<MealEntry[]>([]);
  const [labs, setLabs] = useState<LabEntry[]>([]);
  const [treatments, setTreatments] = useState<TreatmentEntry[]>([]);

  const [activePlan, setActivePlan] = useState<TreatmentPlan | null>(null);
  const [planItems, setPlanItems] = useState<TreatmentPlanItem[]>([]);
  const [planItemHistory, setPlanItemHistory] = useState<
    Array<TreatmentPlanItem & { deletedAt: number }>
  >([]);
  const [careTeam, setCareTeam] = useState<CareTeamMember[]>([]);
  const [doctorConversations, setDoctorConversations] = useState<
    DoctorConversation[]
  >([]);
  const [doctorUnreadCounts, setDoctorUnreadCounts] = useState<
    Record<string, number>
  >({});
  const [aiMessages, setAiMessages] = useState<AIMessage[]>([]);
  const [aiHasMore, setAiHasMore] = useState(true);
  const [aiLoadingMore, setAiLoadingMore] = useState(false);
  const [aiOldestCursor, setAiOldestCursor] = useState<string | null>(null);

  const [coreLoaded, setCoreLoaded] = useState(true);
  const [chatLoaded, setChatLoaded] = useState(true);
  const [coreHydrationError, setCoreHydrationError] = useState<string | null>(
    null,
  );
  const [chatHydrationError, setChatHydrationError] = useState<string | null>(
    null,
  );
  const lastSimpleraIngestAtRef = useRef<number>(0);
  const entriesRef = useRef<GlucoseEntry[]>([]);

  const lastTreatmentNotifyAtRef = useRef<number>(0);
  const lastTreatmentFingerprintRef = useRef<string | null>(null);
  const treatmentFingerprintInitializedRef = useRef(false);

  const isHydrating = useMemo(() => {
    if (!user || role !== "patient") return false;
    return !coreLoaded || !chatLoaded;
  }, [user, role, coreLoaded, chatLoaded]);

  const hydrationError = useMemo(() => {
    const parts = [coreHydrationError, chatHydrationError].filter(
      (x): x is string => !!x,
    );
    return parts.length === 0 ? null : parts.join("\n");
  }, [coreHydrationError, chatHydrationError]);

  function errToString(e: unknown) {
    if (e instanceof Error) return e.message;
    try {
      return JSON.stringify(e);
    } catch {
      return String(e);
    }
  }

  const updateProfile: AppStore["updateProfile"] = useCallback((patch) => {
    setProfile((prev) => ({ ...prev, ...patch }));
  }, []);

  useEffect(() => {
    // Keep targets in sync with Supabase auth metadata (matches @Diabet-app behavior).
    // Expected keys in user_metadata: glucose_min / glucose_max (mg/dL).
    if (!user || role !== "patient") return;
    const meta = (user.user_metadata as any) ?? {};
    const rawMin =
      meta.glucose_min ?? meta.glucoseMin ?? meta.glucose_min_mg_dl;
    const rawMax =
      meta.glucose_max ?? meta.glucoseMax ?? meta.glucose_max_mg_dl;
    const min =
      typeof rawMin === "string"
        ? Number(rawMin)
        : typeof rawMin === "number"
          ? rawMin
          : null;
    const max =
      typeof rawMax === "string"
        ? Number(rawMax)
        : typeof rawMax === "number"
          ? rawMax
          : null;
    if (!Number.isFinite(min) || !Number.isFinite(max)) return;
    if ((min as number) <= 0 || (max as number) <= 0) return;
    if ((min as number) >= (max as number)) return;
    setGlucoseTargets({
      glucoseMinMgDl: Math.round(min as number),
      glucoseMaxMgDl: Math.round(max as number),
    });
  }, [user, role]);

  // Backend sync (patient only). Keeps the current UI/API stable: same screens, now real data.
  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (!user || role !== "patient") {
        setCoreLoaded(true);
        setCoreHydrationError(null);
        return;
      }

      setCoreLoaded(false);
      setCoreHydrationError(null);
      // Clear any previous local state; we don't want to show dummy/stale data after login.
      setEntries([]);
      setMeals([]);
      setLabs([]);
      setTreatments([]);
      setActivePlan(null);
      setPlanItems([]);
      try {
        const [g, m, l, t] = await Promise.all([
          glucoseAPI.getAll(user.id),
          mealsAPI.getAll(user.id),
          labsAPI.getAll(user.id),
          treatmentAPI.getAll(user.id),
        ] as const);

        if (cancelled) return;

        setEntries(
          g
            .map((r) => ({
              id: r.id,
              valueMgDl: Math.round(Number(r.value)),
              timestamp: new Date(r.date).getTime(),
              meal: (r.meal_tag as MealTag | undefined) ?? undefined,
              note: r.notes ?? undefined,
            }))
            .sort((a, b) => b.timestamp - a.timestamp),
        );

        setMeals(
          m
            .map((row) => ({
              id: row.id,
              name: row.name,
              carbsG: Number(row.carbs),
              proteinG: row.protein != null ? Number(row.protein) : undefined,
              fatG: row.fat != null ? Number(row.fat) : undefined,
              calories: row.calories != null ? Number(row.calories) : undefined,
              timestamp: new Date(row.date).getTime(),
              note: row.description ?? undefined,
              photoUrl: row.photo_url ?? undefined,
            }))
            .sort((a, b) => b.timestamp - a.timestamp),
        );

        setLabs(
          l
            .map((row) => ({
              id: row.id,
              testName: row.test_name,
              value: row.value,
              timestamp: new Date(row.date).getTime(),
              notes: row.notes ?? undefined,
            }))
            .sort((a, b) => b.timestamp - a.timestamp),
        );

        setTreatments(
          t
            .map((row) => ({
              id: row.id,
              treatmentType: (row.treatment_type === "insulin"
                ? "insulin"
                : "medication") as TreatmentType,
              insulinType: row.insulin_type ?? undefined,
              medicationName: row.medication_name ?? undefined,
              dose: Number(row.dose),
              doseUnit: (row.dose_unit === "U" ? "U" : "mg") as "U" | "mg",
              timestamp: new Date(row.timestamp).getTime(),
              notes: row.notes ?? undefined,
            }))
            .sort((a, b) => b.timestamp - a.timestamp),
        );

        // Treatment plan + items
        try {
          const plan = await treatmentPlanAPI.getActiveByPatient(user.id);
          if (cancelled) return;

          if (!plan) {
            setActivePlan(null);
            setPlanItems([]);
            setPlanItemHistory([]);
            void syncTreatmentDoseReminders({ planId: null, items: [] });
          } else {
            setActivePlan({
              id: plan.id,
              title: plan.title,
              startDate: new Date(plan.start_date).getTime(),
              notes: plan.notes ?? undefined,
              isActive: plan.is_active,
            });

            const items = await treatmentItemAPI.getByPlan(plan.id);
            if (cancelled) return;

            const mapped = items.map((it) => ({
              id: it.id,
              type:
                it.type === "medication"
                  ? "medication"
                  : it.type === "lifestyle"
                    ? "other"
                    : "other",
              name: it.name,
              dosage: it.dosage,
              frequency: it.frequency,
              timeOfDay: it.time_of_day ?? undefined,
              instructions: it.instructions ?? undefined,
            }));
            setPlanItems(mapped);

            const historyRows = await treatmentItemAPI.getHistoryByPlan(
              plan.id,
            );
            if (!cancelled) {
              setPlanItemHistory(
                historyRows.map((row) => ({
                  id: row.id,
                  type:
                    row.type === "medication"
                      ? "medication"
                      : row.type === "lifestyle"
                        ? "insulin"
                        : "other",
                  name: row.name,
                  dosage: row.dosage,
                  frequency: row.frequency,
                  timeOfDay: row.time_of_day ?? undefined,
                  instructions: row.instructions ?? undefined,
                  deletedAt: new Date(row.deleted_at!).getTime(),
                })),
              );
            }

            void syncTreatmentDoseReminders({
              planId: plan.id,
              planTitle: plan.title,
              items: mapped,
            });
          }
        } catch {
          // If plan tables aren't deployed yet, keep empty (no dummy data).
        }
      } catch (e) {
        // If backend is not ready, keep empty state (no dummy data).
        setCoreHydrationError(errToString(e));
      } finally {
        if (!cancelled) setCoreLoaded(true);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [user, role]);

  // Realtime notifications for treatment plan changes (doctor updates)
  useEffect(() => {
    if (!user || role !== "patient") return;

    let cancelled = false;
    let planChannel: any = null;
    let itemsChannel: any = null;
    let refreshTimer: any = null;
    let pollTimer: any = null;
    let appStateSub: any = null;

    const refreshPlanAndItems = async (opts?: {
      notifyIfChanged?: boolean;
    }) => {
      try {
        const plan = await treatmentPlanAPI.getActiveByPatient(user.id);
        if (cancelled) return;

        if (!plan) {
          const nextFingerprint = "none";
          if (
            opts?.notifyIfChanged &&
            treatmentFingerprintInitializedRef.current
          ) {
            if (
              lastTreatmentFingerprintRef.current &&
              lastTreatmentFingerprintRef.current !== nextFingerprint
            ) {
              void maybeNotify();
            }
          }
          lastTreatmentFingerprintRef.current = nextFingerprint;
          treatmentFingerprintInitializedRef.current = true;
          setActivePlan(null);
          setPlanItems([]);
          setPlanItemHistory([]);
          void syncTreatmentDoseReminders({ planId: null, items: [] });
          return;
        }

        setActivePlan({
          id: plan.id,
          title: plan.title,
          startDate: new Date(plan.start_date).getTime(),
          notes: plan.notes ?? undefined,
          isActive: plan.is_active,
        });

        const items = await treatmentItemAPI.getByPlan(plan.id);
        if (cancelled) return;
        const mapped = items.map((it) => ({
          id: it.id,
          type:
            it.type === "medication"
              ? "medication"
              : it.type === "lifestyle"
                ? "other"
                : "other",
          name: it.name,
          dosage: it.dosage,
          frequency: it.frequency,
          timeOfDay: it.time_of_day ?? undefined,
          instructions: it.instructions ?? undefined,
        }));
        setPlanItems(mapped);

        const historyRows = await treatmentItemAPI.getHistoryByPlan(plan.id);
        if (!cancelled) {
          setPlanItemHistory(
            historyRows.map((row) => ({
              id: row.id,
              type:
                row.type === "medication"
                  ? "medication"
                  : row.type === "lifestyle"
                    ? "insulin"
                    : "other",
              name: row.name,
              dosage: row.dosage,
              frequency: row.frequency,
              timeOfDay: row.time_of_day ?? undefined,
              instructions: row.instructions ?? undefined,
              deletedAt: new Date(row.deleted_at!).getTime(),
            })),
          );
        }

        void syncTreatmentDoseReminders({
          planId: plan.id,
          planTitle: plan.title,
          items: mapped,
        });

        // Detect changes even if realtime is not enabled server-side.
        const nextFingerprint = `${plan.id}:${String((plan as any).updated_at ?? plan.created_at ?? "")}:${items
          .map(
            (it: any) =>
              `${it.id}:${String(it.updated_at ?? it.created_at ?? "")}`,
          )
          .join("|")}`;
        if (
          opts?.notifyIfChanged &&
          treatmentFingerprintInitializedRef.current
        ) {
          if (
            lastTreatmentFingerprintRef.current &&
            lastTreatmentFingerprintRef.current !== nextFingerprint
          ) {
            void maybeNotify();
          }
        }
        lastTreatmentFingerprintRef.current = nextFingerprint;
        treatmentFingerprintInitializedRef.current = true;
      } catch {
        // ignore refresh errors (RLS / not deployed yet)
      }
    };

    const scheduleRefresh = () => {
      if (cancelled) return;
      if (refreshTimer) clearTimeout(refreshTimer);
      // Debounce bursts of updates (doctor edits multiple fields/items quickly)
      refreshTimer = setTimeout(() => {
        void refreshPlanAndItems({ notifyIfChanged: true });
      }, 120);
    };

    const maybeNotify = async () => {
      try {
        const prefs = await getNotificationPrefs();
        if (!prefs.treatmentChangesEnabled) return;
        const now = Date.now();
        if (now - lastTreatmentNotifyAtRef.current < 5000) return;
        lastTreatmentNotifyAtRef.current = now;
        await notifyTreatmentChanged();
      } catch {
        // ignore
      }
    };

    // Plans for this patient
    planChannel = supabase
      .channel(`treatment-plans-${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "app_adf262f319_treatment_plans",
          filter: `patient_id=eq.${user.id}`,
        },
        () => {
          if (cancelled) return;
          void maybeNotify();
          // Update UI immediately, then debounce a follow-up refresh for item bursts.
          void refreshPlanAndItems({ notifyIfChanged: false });
          scheduleRefresh();
        },
      )
      .subscribe();

    // Items for current active plan (if any)
    if (activePlan?.id) {
      itemsChannel = supabase
        .channel(`treatment-items-${activePlan.id}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "app_adf262f319_treatment_items",
            filter: `treatment_plan_id=eq.${activePlan.id}`,
          },
          () => {
            if (cancelled) return;
            void maybeNotify();
            void refreshPlanAndItems({ notifyIfChanged: false });
            scheduleRefresh();
          },
        )
        .subscribe();
    }

    // Initial sync without notifying (avoids "changed" notification on first load)
    void refreshPlanAndItems({ notifyIfChanged: false });

    // Poll fallback (works even when realtime isn't enabled in Supabase for these tables)
    pollTimer = setInterval(() => {
      if (cancelled) return;
      void refreshPlanAndItems({ notifyIfChanged: true });
    }, 60_000);

    // Refresh when app comes to foreground (doctor may have updated in background)
    appStateSub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void refreshPlanAndItems({ notifyIfChanged: true });
      }
    });

    return () => {
      cancelled = true;
      try {
        if (refreshTimer) clearTimeout(refreshTimer);
      } catch {
        // ignore
      }
      try {
        if (pollTimer) clearInterval(pollTimer);
      } catch {
        // ignore
      }
      try {
        appStateSub?.remove?.();
      } catch {
        // ignore
      }
      try {
        planChannel?.unsubscribe?.();
      } catch {
        // ignore
      }
      try {
        itemsChannel?.unsubscribe?.();
      } catch {
        // ignore
      }
    };
  }, [user, role, activePlan?.id]);

  // Backend sync for chat + inbox (like Diabet-app)
  useEffect(() => {
    let cancelled = false;
    let channel: any = null;
    let careChannel: any = null;
    let lastCareNotifyAt = 0;

    async function loadChatAndInbox() {
      if (!user || role !== "patient") {
        setChatLoaded(true);
        setChatHydrationError(null);
        return;
      }

      setChatLoaded(false);
      setChatHydrationError(null);
      // Clear previous state; show only backend data.
      setCareTeam([]);
      setDoctorConversations([]);
      setDoctorUnreadCounts({});
      setAiMessages([]);
      setAiHasMore(true);
      setAiOldestCursor(null);

      const refreshCareTeamOnly = async (opts?: {
        notify?: { caregiverId: string; relationType: string };
      }) => {
        try {
          const relations = await careRelationAPI.getAllForPatient(user.id);
          if (cancelled) return;
          const caregiverProfiles = await Promise.all(
            relations.map((r) => getUserProfile(r.caregiver_id)),
          );
          if (cancelled) return;

          const nextCareTeam: CareTeamMember[] = relations
            .map((rel, idx) => ({ rel, prof: caregiverProfiles[idx] ?? null }))
            .filter(
              (
                x,
              ): x is {
                rel: (typeof relations)[number];
                prof: NonNullable<typeof x.prof>;
              } => !!x.prof,
            )
            .map(({ rel, prof }) => ({
              id: prof.id,
              relationId: rel.id,
              relationType: rel.relation_type,
              name: prof.full_name || prof.email || "Specialist",
              role:
                rel.relation_type === "nutritionist"
                  ? "Dietitian"
                  : rel.relation_type === "family"
                    ? "Educator"
                    : "Doctor",
              organization: prof.clinic_name ?? undefined,
              email: prof.email ?? undefined,
            }));
          setCareTeam(nextCareTeam);

          if (opts?.notify) {
            try {
              const prefs = await getNotificationPrefs();
              if (!prefs.careTeamChangesEnabled) return;
              const now = Date.now();
              if (now - lastCareNotifyAt < 5000) return;
              lastCareNotifyAt = now;

              const prof = await getUserProfile(opts.notify.caregiverId);
              const name = prof?.full_name || prof?.email || "un specialist";
              const rel =
                opts.notify.relationType === "nutritionist"
                  ? "Nutriționist"
                  : opts.notify.relationType === "family"
                    ? "Familie"
                    : "Doctor";
              await notifyCareTeamChanged({ name, role: rel });
            } catch {
              // ignore
            }
          }
        } catch {
          // ignore
        }
      };
      try {
        // 1) Care team (from relations) + unread counts
        const [relations, unread] = await Promise.all([
          careRelationAPI.getAllForPatient(user.id),
          directMessageAPI.getUnreadCountsForReceiver(user.id),
        ]);

        if (cancelled) return;

        const caregiverProfiles = await Promise.all(
          relations.map((r) => getUserProfile(r.caregiver_id)),
        );
        if (cancelled) return;

        const nextCareTeam: CareTeamMember[] = relations
          .map((rel, idx) => ({ rel, prof: caregiverProfiles[idx] ?? null }))
          .filter(
            (
              x,
            ): x is {
              rel: (typeof relations)[number];
              prof: NonNullable<typeof x.prof>;
            } => !!x.prof,
          )
          .map(({ rel, prof }) => ({
            id: prof.id,
            relationId: rel.id,
            relationType: rel.relation_type,
            name: prof.full_name || prof.email || "Specialist",
            role:
              rel.relation_type === "nutritionist"
                ? "Dietitian"
                : rel.relation_type === "family"
                  ? "Educator"
                  : "Doctor",
            organization: prof.clinic_name ?? undefined,
            email: prof.email ?? undefined,
          }));

        setCareTeam(nextCareTeam);
        setDoctorUnreadCounts(unread);

        // Ensure doctorConversations list exists for connected doctors (messages are loaded on-demand)
        setDoctorConversations((prev) => {
          const byId = new Map(prev.map((c) => [c.doctorId, c] as const));
          const next: DoctorConversation[] = [];
          for (const m of nextCareTeam.filter((x) => x.role === "Doctor")) {
            const existing = byId.get(m.id);
            next.push(
              existing ?? { doctorId: m.id, doctorName: m.name, messages: [] },
            );
          }
          return next;
        });
      } catch (e) {
        // keep empty
        setChatHydrationError(errToString(e));
      }

      try {
        // 2) AI chat history (paged)
        const pageSize = 30;
        const rows = await chatAPI.getPage({
          userId: user.id,
          limit: pageSize,
        });
        if (cancelled) return;

        const mapped = rows
          .map((r) => ({
            id: r.id,
            role: r.role,
            text: r.content,
            timestamp: new Date(r.created_at).getTime(),
          }))
          .sort((a, b) => a.timestamp - b.timestamp);

        setAiMessages(mapped);
        setAiHasMore(rows.length === pageSize);
        const oldest = rows[rows.length - 1]?.created_at ?? null; // rows are desc
        setAiOldestCursor(oldest);
      } catch (e) {
        // keep empty
        setAiHasMore(false);
        setAiOldestCursor(null);
        setChatHydrationError((prev) => prev ?? errToString(e));
      }

      try {
        // 3) Realtime inbox updates
        channel = await directMessageAPI.subscribeToMessages((msg) => {
          if (cancelled) return;

          // increment unread for sender
          setDoctorUnreadCounts((prev) => ({
            ...prev,
            [msg.sender_id]: (prev[msg.sender_id] ?? 0) + 1,
          }));

          // append into loaded conversation (if present)
          setDoctorConversations((prev) => {
            const idx = prev.findIndex((c) => c.doctorId === msg.sender_id);
            if (idx === -1) return prev;
            const conv = prev[idx];
            const nextMsg: DoctorMessage = {
              id: msg.id,
              from: "doctor",
              text: msg.message,
              timestamp: new Date(msg.created_at).getTime(),
              read: msg.is_read,
            };
            const next = [...prev];
            next[idx] = {
              ...conv,
              messages: [...conv.messages, nextMsg].sort(
                (a, b) => a.timestamp - b.timestamp,
              ),
            };
            return next;
          });

          // Local notification (if enabled)
          void (async () => {
            try {
              const prefs = await getNotificationPrefs();
              if (prefs.doctorMessagesEnabled) await notifyDoctorMessage();
            } catch {
              // ignore
            }
          })();
        });
      } catch {
        // ignore realtime
      }

      try {
        // 4) Realtime care team updates (when doctor connects via invite code)
        careChannel = supabase
          .channel(`care-relations-${user.id}`)
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "app_adf262f319_care_relations",
              filter: `patient_id=eq.${user.id}`,
            },
            (payload: any) => {
              if (cancelled) return;
              const ev = String(
                payload?.eventType ?? payload?.event ?? "",
              ).toUpperCase();
              if (ev === "INSERT") {
                const caregiverId = String(payload?.new?.caregiver_id ?? "");
                const relationType = String(payload?.new?.relation_type ?? "");
                void refreshCareTeamOnly({
                  notify: { caregiverId, relationType },
                });
              } else {
                void refreshCareTeamOnly();
              }
            },
          )
          .subscribe();
      } catch {
        // ignore realtime
      } finally {
        if (!cancelled) setChatLoaded(true);
      }
    }

    void loadChatAndInbox();

    return () => {
      cancelled = true;
      try {
        channel?.unsubscribe?.();
      } catch {
        // ignore
      }
      try {
        careChannel?.unsubscribe?.();
      } catch {
        // ignore
      }
    };
  }, [user, role]);

  const addEntry: AppStore["addEntry"] = useCallback(
    async (input) => {
      const valueMgDl = mgDlFromValue(input.value, input.unit);
      const now = input.timestamp ? new Date(input.timestamp) : new Date();

      // Local-only fallback
      if (!user || role !== "patient") {
        const next: GlucoseEntry = {
          id: makeId(),
          valueMgDl,
          timestamp: now.getTime(),
          meal: input.meal,
          note: input.note?.trim() ? input.note.trim() : undefined,
        };
        setEntries((prev) => [next, ...prev]);
        return;
      }

      const row = await glucoseAPI.create({
        user_id: user.id,
        value: valueMgDl,
        date: now.toISOString(),
        notes: input.note?.trim() ? input.note.trim() : null,
        meal_tag: input.meal ?? null,
      });

      const next: GlucoseEntry = {
        id: row.id,
        valueMgDl: Math.round(Number(row.value)),
        timestamp: new Date(row.date).getTime(),
        meal: (row.meal_tag as MealTag | undefined) ?? undefined,
        note: row.notes ?? undefined,
      };
      setEntries((prev) => [next, ...prev]);
    },
    [user, role],
  );

  useEffect(() => {
    entriesRef.current = entries;
  }, [entries]);

  useEffect(() => {
    if (!user || role !== "patient") return;

    const sub = addSimpleraGlucoseIngestListener((reading) => {
      // Avoid duplicate inserts from the same notification burst.
      const lastIngest = lastSimpleraIngestAtRef.current;
      if (reading.timestamp - lastIngest < 60_000) return;

      // Avoid creating near-identical "Senzor" entries if OS reposts the same value.
      const duplicate = entriesRef.current.some(
        (e) =>
          e.note === "Senzor" &&
          Math.abs(e.timestamp - reading.timestamp) < 2 * 60_000 &&
          Math.abs(e.valueMgDl - mgDlFromValue(reading.value, reading.unit)) <= 1,
      );
      if (duplicate) return;

      lastSimpleraIngestAtRef.current = reading.timestamp;
      void addEntry({
        value: reading.value,
        unit: reading.unit,
        timestamp: reading.timestamp,
        note: "Senzor",
      });
    });

    return () => {
      sub.remove();
    };
  }, [user, role, addEntry]);

  const removeEntry: AppStore["removeEntry"] = useCallback(
    async (id) => {
      setEntries((prev) => prev.filter((e) => e.id !== id));
      if (!user || role !== "patient") return;
      try {
        await glucoseAPI.delete(id);
      } catch {
        // ignore
      }
    },
    [user, role],
  );

  const addMeal: AppStore["addMeal"] = useCallback(
    async (input) => {
      const now = input.timestamp ? new Date(input.timestamp) : new Date();
      const name = input.name.trim() || "Masă";
      const note = input.note?.trim() ? input.note.trim() : undefined;

      if (!user || role !== "patient") {
        const next: MealEntry = {
          id: makeId(),
          name,
          carbsG: input.carbsG,
          proteinG: input.proteinG,
          fatG: input.fatG,
          calories: input.calories,
          timestamp: now.getTime(),
          note,
          photoUrl: input.photoUrl ?? undefined,
        };
        setMeals((prev) => [next, ...prev]);
        try {
          const prefs = await getNotificationPrefs();
          if (prefs.afterMealEnabled)
            await scheduleAfterMealReminder(next.timestamp);
        } catch {
          // ignore
        }
        return;
      }

      const row = await mealsAPI.create({
        user_id: user.id,
        name,
        carbs: input.carbsG,
        protein: input.proteinG ?? null,
        fat: input.fatG ?? null,
        calories: input.calories ?? null,
        description: note ?? null,
        date: now.toISOString(),
        photo_url: input.photoUrl ?? null,
      });

      const next: MealEntry = {
        id: row.id,
        name: row.name,
        carbsG: Number(row.carbs),
        proteinG: row.protein != null ? Number(row.protein) : undefined,
        fatG: row.fat != null ? Number(row.fat) : undefined,
        calories: row.calories != null ? Number(row.calories) : undefined,
        timestamp: new Date(row.date).getTime(),
        note: row.description ?? undefined,
        photoUrl: row.photo_url ?? undefined,
      };
      setMeals((prev) => [next, ...prev]);

      try {
        const prefs = await getNotificationPrefs();
        if (prefs.afterMealEnabled)
          await scheduleAfterMealReminder(next.timestamp);
      } catch {
        // ignore
      }
    },
    [user, role],
  );

  const removeMeal: AppStore["removeMeal"] = useCallback(
    async (id) => {
      setMeals((prev) => prev.filter((m) => m.id !== id));
      if (!user || role !== "patient") return;
      try {
        await mealsAPI.delete(id);
      } catch {
        // ignore
      }
    },
    [user, role],
  );

  const addLab: AppStore["addLab"] = useCallback(
    async (input) => {
      const now = input.timestamp ? new Date(input.timestamp) : new Date();
      const testName = input.testName.trim() || "Test";
      const value = input.value.trim() || "—";
      const notes = input.notes?.trim() ? input.notes.trim() : undefined;

      if (!user || role !== "patient") {
        const next: LabEntry = {
          id: makeId(),
          testName,
          value,
          timestamp: now.getTime(),
          notes,
        };
        setLabs((prev) => [next, ...prev]);
        return;
      }

      const row = await labsAPI.create({
        user_id: user.id,
        test_name: testName,
        value,
        date: now.toISOString(),
        notes: notes ?? null,
        photo_url: input.photoUrl ?? null,
        photo_urls: input.photoUrls ?? null,
      });

      const next: LabEntry = {
        id: row.id,
        testName: row.test_name,
        value: row.value,
        timestamp: new Date(row.date).getTime(),
        notes: row.notes ?? undefined,
      };
      setLabs((prev) => [next, ...prev]);
    },
    [user, role],
  );

  const removeLab: AppStore["removeLab"] = useCallback(
    async (id) => {
      setLabs((prev) => prev.filter((l) => l.id !== id));
      if (!user || role !== "patient") return;
      try {
        await labsAPI.delete(id);
      } catch {
        // ignore
      }
    },
    [user, role],
  );

  const addTreatment: AppStore["addTreatment"] = useCallback(
    async (input) => {
      const now = input.timestamp ? new Date(input.timestamp) : new Date();
      const medicationName = input.medicationName?.trim()
        ? input.medicationName.trim()
        : undefined;
      const notes = input.notes?.trim() ? input.notes.trim() : undefined;

      if (!user || role !== "patient") {
        const next: TreatmentEntry = {
          id: makeId(),
          timestamp: now.getTime(),
          treatmentType: input.treatmentType,
          insulinType: input.insulinType,
          medicationName,
          dose: input.dose,
          doseUnit: input.doseUnit,
          notes,
        };
        setTreatments((prev) => [next, ...prev]);
        return;
      }

      const row = await treatmentAPI.create({
        user_id: user.id,
        treatment_type: input.treatmentType === "insulin" ? "insulin" : "pills",
        insulin_type:
          input.treatmentType === "insulin"
            ? (input.insulinType ?? null)
            : null,
        medication_name:
          input.treatmentType === "medication"
            ? (medicationName ?? null)
            : null,
        dose: input.dose,
        dose_unit: input.doseUnit,
        timestamp: now.toISOString(),
        notes: notes ?? null,
      });

      const next: TreatmentEntry = {
        id: row.id,
        timestamp: new Date(row.timestamp).getTime(),
        treatmentType:
          row.treatment_type === "insulin" ? "insulin" : "medication",
        insulinType: row.insulin_type ?? undefined,
        medicationName: row.medication_name ?? undefined,
        dose: Number(row.dose),
        doseUnit: row.dose_unit === "U" ? "U" : "mg",
        notes: row.notes ?? undefined,
      };
      setTreatments((prev) => [next, ...prev]);
    },
    [user, role],
  );

  const removeTreatment: AppStore["removeTreatment"] = useCallback(
    async (id) => {
      setTreatments((prev) => prev.filter((t) => t.id !== id));
      if (!user || role !== "patient") return;
      try {
        await treatmentAPI.delete(id);
      } catch {
        // ignore
      }
    },
    [user, role],
  );

  const mapItemRowToPlanItem = useCallback((row: any): TreatmentPlanItem => {
    return {
      id: row.id,
      type:
        row.type === "medication"
          ? "medication"
          : row.type === "lifestyle"
            ? "insulin"
            : "other",
      name: row.name,
      dosage: row.dosage,
      frequency: row.frequency,
      timeOfDay: row.time_of_day ?? undefined,
      instructions: row.instructions ?? undefined,
    };
  }, []);

  const updatePlanItem: AppStore["updatePlanItem"] = useCallback(
    async (itemId, payload) => {
      if (!user || role !== "patient" || !activePlan) return;
      const apiPayload: Record<string, unknown> = {};
      if (payload.type !== undefined)
        apiPayload.type =
          payload.type === "insulin" ? "lifestyle" : payload.type;
      if (payload.name !== undefined) apiPayload.name = payload.name;
      if (payload.dosage !== undefined) apiPayload.dosage = payload.dosage;
      if (payload.frequency !== undefined)
        apiPayload.frequency = payload.frequency;
      if (payload.timeOfDay !== undefined)
        apiPayload.time_of_day = payload.timeOfDay || null;
      if (payload.instructions !== undefined)
        apiPayload.instructions = payload.instructions || null;

      const row = await treatmentItemAPI.update(itemId, apiPayload as any);
      const updated = mapItemRowToPlanItem(row);
      setPlanItems((prev) =>
        prev.map((it) => (it.id === itemId ? updated : it)),
      );
      void syncTreatmentDoseReminders({
        planId: activePlan.id,
        planTitle: activePlan.title,
        items: planItems.map((it) => (it.id === itemId ? updated : it)),
      });
    },
    [user, role, activePlan, planItems, mapItemRowToPlanItem],
  );

  const addPlanItem: AppStore["addPlanItem"] = useCallback(
    async (planId, payload) => {
      if (
        !user ||
        role !== "patient" ||
        !activePlan ||
        activePlan.id !== planId
      )
        return;
      const row = await treatmentItemAPI.create(planId, {
        type: payload.type === "insulin" ? "lifestyle" : payload.type,
        name: payload.name,
        dosage: payload.dosage,
        frequency: payload.frequency,
        time_of_day: payload.timeOfDay ?? null,
        instructions: payload.instructions ?? null,
      });
      const newItem = mapItemRowToPlanItem(row);
      setPlanItems((prev) => [...prev, newItem]);
      void syncTreatmentDoseReminders({
        planId: activePlan.id,
        planTitle: activePlan.title,
        items: [...planItems, newItem],
      });
    },
    [user, role, activePlan, planItems, mapItemRowToPlanItem],
  );

  const deletePlanItem: AppStore["deletePlanItem"] = useCallback(
    async (itemId) => {
      if (!user || role !== "patient" || !activePlan) return;
      await treatmentItemAPI.delete(itemId);
      const nextItems = planItems.filter((it) => it.id !== itemId);
      setPlanItems(nextItems);
      void syncTreatmentDoseReminders({
        planId: activePlan.id,
        planTitle: activePlan.title,
        items: nextItems,
      });
      const historyRows = await treatmentItemAPI.getHistoryByPlan(
        activePlan.id,
      );
      setPlanItemHistory(
        historyRows.map((row) => ({
          id: row.id,
          type:
            row.type === "medication"
              ? "medication"
              : row.type === "lifestyle"
                ? "insulin"
                : "other",
          name: row.name,
          dosage: row.dosage,
          frequency: row.frequency,
          timeOfDay: row.time_of_day ?? undefined,
          instructions: row.instructions ?? undefined,
          deletedAt: new Date(row.deleted_at!).getTime(),
        })),
      );
    },
    [user, role, activePlan, planItems],
  );

  const loadPlanItemHistory: AppStore["loadPlanItemHistory"] =
    useCallback(async () => {
      if (!user || role !== "patient" || !activePlan) return;
      const historyRows = await treatmentItemAPI.getHistoryByPlan(
        activePlan.id,
      );
      setPlanItemHistory(
        historyRows.map((row) => ({
          id: row.id,
          type:
            row.type === "medication"
              ? "medication"
              : row.type === "lifestyle"
                ? "insulin"
                : "other",
          name: row.name,
          dosage: row.dosage,
          frequency: row.frequency,
          timeOfDay: row.time_of_day ?? undefined,
          instructions: row.instructions ?? undefined,
          deletedAt: new Date(row.deleted_at!).getTime(),
        })),
      );
    }, [user, role, activePlan]);

  const loadDoctorConversation: AppStore["loadDoctorConversation"] =
    useCallback(
      async (doctorId) => {
        if (!user || role !== "patient") return;

        const rows = await directMessageAPI.getMessages(doctorId);
        const doctorName =
          careTeam.find((m) => m.id === doctorId)?.name ?? "Doctor";

        const mapped: DoctorMessage[] = rows.map((r) => {
          const mine = r.sender_id === user.id;
          return {
            id: r.id,
            from: mine ? "patient" : "doctor",
            text: r.message,
            timestamp: new Date(r.created_at).getTime(),
            read: mine ? true : r.is_read,
          };
        });

        setDoctorConversations((prev) => {
          const idx = prev.findIndex((c) => c.doctorId === doctorId);
          const nextConv: DoctorConversation = {
            doctorId,
            doctorName,
            messages: [...mapped].sort((a, b) => a.timestamp - b.timestamp),
          };
          if (idx === -1) return [...prev, nextConv];
          const next = [...prev];
          next[idx] = nextConv;
          return next;
        });
      },
      [user, role, careTeam],
    );

  const sendDoctorMessage: AppStore["sendDoctorMessage"] = useCallback(
    async (doctorId, text) => {
      const cleaned = text.trim();
      if (!cleaned) return;

      // Local fallback
      if (!user || role !== "patient") {
        const patientMsg: DoctorMessage = {
          id: makeId(),
          from: "patient",
          text: cleaned,
          timestamp: Date.now(),
          read: true,
        };
        setDoctorConversations((prev) => {
          const idx = prev.findIndex((c) => c.doctorId === doctorId);
          const doctorName =
            careTeam.find((m) => m.id === doctorId)?.name ?? "Doctor";
          if (idx === -1)
            return [...prev, { doctorId, doctorName, messages: [patientMsg] }];
          const next = [...prev];
          next[idx] = {
            ...next[idx],
            messages: [...next[idx].messages, patientMsg],
          };
          return next;
        });
        return;
      }

      const row = await directMessageAPI.send(doctorId, cleaned);
      const mine: DoctorMessage = {
        id: row.id,
        from: "patient",
        text: row.message,
        timestamp: new Date(row.created_at).getTime(),
        read: true,
      };

      setDoctorConversations((prev) => {
        const idx = prev.findIndex((c) => c.doctorId === doctorId);
        const doctorName =
          careTeam.find((m) => m.id === doctorId)?.name ?? "Doctor";
        if (idx === -1)
          return [...prev, { doctorId, doctorName, messages: [mine] }];
        const next = [...prev];
        next[idx] = {
          ...next[idx],
          messages: [...next[idx].messages, mine].sort(
            (a, b) => a.timestamp - b.timestamp,
          ),
        };
        return next;
      });
    },
    [user, role, careTeam],
  );

  const markDoctorMessagesRead: AppStore["markDoctorMessagesRead"] =
    useCallback(
      async (doctorId) => {
        // Optimistic: clear badge now
        setDoctorUnreadCounts((prev) => ({ ...prev, [doctorId]: 0 }));
        setDoctorConversations((prev) =>
          prev.map((c) =>
            c.doctorId !== doctorId
              ? c
              : {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.from === "doctor" ? { ...m, read: true } : m,
                  ),
                },
          ),
        );

        if (!user || role !== "patient") return;
        try {
          await directMessageAPI.markAsRead(doctorId);
        } catch {
          // ignore
        }
      },
      [user, role],
    );

  const removeCareTeamRelation: AppStore["removeCareTeamRelation"] =
    useCallback(
      async (relationId) => {
        // Optimistic: remove from UI immediately
        const prev = careTeam;
        const removed = prev.find((m) => m.relationId === relationId) ?? null;
        setCareTeam((cur) => cur.filter((m) => m.relationId !== relationId));

        // Also clean local chat state for that doctor (if applicable)
        if (removed?.id) {
          setDoctorUnreadCounts((cur) => {
            const next = { ...cur };
            delete next[removed.id];
            return next;
          });
          setDoctorConversations((cur) =>
            cur.filter((c) => c.doctorId !== removed.id),
          );
        }

        if (!user || role !== "patient") return;
        try {
          await careRelationAPI.delete(relationId);
        } catch (e) {
          // rollback
          setCareTeam(prev);
          throw e;
        }
      },
      [careTeam, user, role],
    );

  const unreadDoctorMessages = useMemo(() => {
    return Object.values(doctorUnreadCounts).reduce(
      (sum, v) => sum + (Number.isFinite(v) ? v : 0),
      0,
    );
  }, [doctorUnreadCounts]);

  const loadMoreAiMessages: AppStore["loadMoreAiMessages"] =
    useCallback(async () => {
      if (!user || role !== "patient") return;
      if (aiLoadingMore || !aiHasMore || !aiOldestCursor) return;

      setAiLoadingMore(true);
      try {
        const pageSize = 30;
        const rows = await chatAPI.getPage({
          userId: user.id,
          limit: pageSize,
          beforeCreatedAt: aiOldestCursor,
        });

        const mappedOlder = rows
          .map((r) => ({
            id: r.id,
            role: r.role,
            text: r.content,
            timestamp: new Date(r.created_at).getTime(),
          }))
          .sort((a, b) => a.timestamp - b.timestamp);

        setAiMessages((prev) => {
          // prepend older messages (prev is chronological)
          const existingIds = new Set(prev.map((m) => m.id));
          const uniqueOlder = mappedOlder.filter((m) => !existingIds.has(m.id));
          return [...uniqueOlder, ...prev];
        });

        setAiHasMore(rows.length === pageSize);
        const oldest = rows[rows.length - 1]?.created_at ?? null;
        setAiOldestCursor(oldest);
      } finally {
        setAiLoadingMore(false);
      }
    }, [user, role, aiLoadingMore, aiHasMore, aiOldestCursor]);

  const sendAiMessage: AppStore["sendAiMessage"] = useCallback(
    async (text, imageUri) => {
      const cleaned = text.trim();
      if (!cleaned && !imageUri) return;

      const contentToPersist = imageUri
        ? cleaned
          ? `${cleaned} [imagine atașată]`
          : "[imagine atașată]"
        : cleaned;

      // Local fallback
      if (!user || role !== "patient") {
        const userMsg: AIMessage = {
          id: makeId(),
          role: "user",
          text: contentToPersist,
          timestamp: Date.now(),
        };
        const reply: AIMessage = {
          id: makeId(),
          role: "assistant",
          text: `Am înțeles. Încearcă să notezi glucoza în jurul meselor și să cauți tipare.`,
          timestamp: Date.now() + 150,
        };
        setAiMessages((prev) =>
          [...prev, userMsg, reply].sort((a, b) => a.timestamp - b.timestamp),
        );
        return;
      }

      let imageBase64: string | null = null;
      if (imageUri) {
        try {
          imageBase64 = await FileSystem.readAsStringAsync(imageUri, {
            encoding: FileSystem.EncodingType.Base64,
          });
        } catch {
          imageBase64 = null;
        }
      }

      // Persist user msg
      const userRow = await chatAPI.create({
        user_id: user.id,
        role: "user",
        content: contentToPersist,
      });
      const userMsg: AIMessage = {
        id: userRow.id,
        role: "user",
        text: userRow.content,
        timestamp: new Date(userRow.created_at).getTime(),
      };
      setAiMessages((prev) =>
        [...prev, userMsg].sort((a, b) => a.timestamp - b.timestamp),
      );

      // Context: ultimele 24h mese, tratament, glicemii pentru răspunsuri relevante
      const now = Date.now();
      const cutoff24h = now - 24 * 60 * 60 * 1000;
      const last24hEntries = entries.filter((e) => e.timestamp >= cutoff24h);
      const last24hMeals = meals.filter((m) => m.timestamp >= cutoff24h);
      const last24hTreatments = treatments.filter(
        (t) => t.timestamp >= cutoff24h,
      );
      const sorted24hEntries = [...last24hEntries].sort(
        (a, b) => a.timestamp - b.timestamp,
      );
      const latest24h = sorted24hEntries[sorted24hEntries.length - 1] ?? null;
      const previous24h =
        sorted24hEntries.length > 1
          ? sorted24hEntries[sorted24hEntries.length - 2]
          : null;
      const inRangeCount24h = sorted24hEntries.filter(
        (e) =>
          e.valueMgDl >= glucoseTargets.glucoseMinMgDl &&
          e.valueMgDl <= glucoseTargets.glucoseMaxMgDl,
      ).length;
      const sensorEntries24h = sorted24hEntries.filter((e) => e.note === "Senzor");
      const lastSensorEntry = sensorEntries24h[sensorEntries24h.length - 1] ?? null;
      const lowsCount24h = sorted24hEntries.filter(
        (e) => e.valueMgDl < glucoseTargets.glucoseMinMgDl,
      ).length;
      const highsCount24h = sorted24hEntries.filter(
        (e) => e.valueMgDl > glucoseTargets.glucoseMaxMgDl,
      ).length;
      const totalCarbs24h = last24hMeals.reduce((sum, m) => sum + m.carbsG, 0);
      const totalInsulin24h = last24hTreatments
        .filter((t) => t.treatmentType === "insulin")
        .reduce((sum, t) => sum + t.dose, 0);
      const context24h = {
        summary: {
          latestGlucoseMgDl: latest24h?.valueMgDl,
          latestGlucoseAt: latest24h?.timestamp,
          previousGlucoseMgDl: previous24h?.valueMgDl,
          deltaMgDl:
            latest24h && previous24h
              ? latest24h.valueMgDl - previous24h.valueMgDl
              : undefined,
          inRangePct:
            sorted24hEntries.length > 0
              ? Math.round((inRangeCount24h / sorted24hEntries.length) * 100)
              : undefined,
          lowsCount: lowsCount24h,
          highsCount: highsCount24h,
          glucoseReadingsCount: sorted24hEntries.length,
          sensorReadingsCount: sensorEntries24h.length,
          lastSensorReadingMgDl: lastSensorEntry?.valueMgDl,
          lastSensorReadingAt: lastSensorEntry?.timestamp,
          mealsCount: last24hMeals.length,
          treatmentsCount: last24hTreatments.length,
          totalCarbsG: totalCarbs24h,
          totalInsulinUnits: totalInsulin24h,
          glucoseMinTargetMgDl: glucoseTargets.glucoseMinMgDl,
          glucoseMaxTargetMgDl: glucoseTargets.glucoseMaxMgDl,
        },
        glucose: sorted24hEntries.slice(-36).map((e) => ({
          valueMgDl: e.valueMgDl,
          timestamp: e.timestamp,
          meal: e.meal,
          note: e.note,
        })),
        meals: [...last24hMeals]
          .sort((a, b) => a.timestamp - b.timestamp)
          .slice(-20)
          .map((m) => ({
          name: m.name,
          carbsG: m.carbsG,
          proteinG: m.proteinG,
          fatG: m.fatG,
          calories: m.calories,
          timestamp: m.timestamp,
          note: m.note,
        })),
        treatments: [...last24hTreatments]
          .sort((a, b) => a.timestamp - b.timestamp)
          .slice(-20)
          .map((t) => ({
          treatmentType: t.treatmentType,
          insulinType: t.insulinType,
          medicationName: t.medicationName,
          dose: t.dose,
          doseUnit: t.doseUnit,
          timestamp: t.timestamp,
          notes: t.notes,
        })),
      };

      // Ask AI + persist assistant reply
      const responseText = await aiChatAPI.ask(
        cleaned || "Ce vezi în această poză?",
        imageBase64,
        context24h,
      );
      const assistantRow = await chatAPI.create({
        user_id: user.id,
        role: "assistant",
        content: responseText,
      });
      const replyMsg: AIMessage = {
        id: assistantRow.id,
        role: "assistant",
        text: assistantRow.content,
        timestamp: new Date(assistantRow.created_at).getTime(),
      };
      setAiMessages((prev) =>
        [...prev, replyMsg].sort((a, b) => a.timestamp - b.timestamp),
      );
    },
    [user, role, entries, meals, treatments, glucoseTargets],
  );

  const value = useMemo<AppStore>(
    () => ({
      isHydrating,
      hydrationError,
      unit,
      setUnit,
      glucoseTargets,
      setGlucoseTargets,
      profile,
      updateProfile,
      entries,
      addEntry,
      removeEntry,
      meals,
      addMeal,
      removeMeal,
      labs,
      addLab,
      removeLab,
      treatments,
      addTreatment,
      removeTreatment,
      activePlan,
      planItems,
      planItemHistory,
      updatePlanItem,
      addPlanItem,
      deletePlanItem,
      loadPlanItemHistory,
      careTeam,
      removeCareTeamRelation,
      doctorConversations,
      doctorUnreadCounts,
      loadDoctorConversation,
      sendDoctorMessage,
      markDoctorMessagesRead,
      unreadDoctorMessages,
      aiMessages,
      aiHasMore,
      aiLoadingMore,
      loadMoreAiMessages,
      sendAiMessage,
    }),
    [
      isHydrating,
      hydrationError,
      unit,
      glucoseTargets,
      profile,
      updateProfile,
      entries,
      addEntry,
      removeEntry,
      meals,
      addMeal,
      removeMeal,
      labs,
      addLab,
      removeLab,
      treatments,
      addTreatment,
      removeTreatment,
      activePlan,
      planItems,
      planItemHistory,
      updatePlanItem,
      addPlanItem,
      deletePlanItem,
      loadPlanItemHistory,
      careTeam,
      removeCareTeamRelation,
      doctorConversations,
      doctorUnreadCounts,
      loadDoctorConversation,
      sendDoctorMessage,
      markDoctorMessagesRead,
      unreadDoctorMessages,
      aiMessages,
      aiHasMore,
      aiLoadingMore,
      loadMoreAiMessages,
      sendAiMessage,
    ],
  );

  return (
    <AppStoreContext.Provider value={value}>
      {children}
    </AppStoreContext.Provider>
  );
}

export function useAppStore() {
  const ctx = useContext(AppStoreContext);
  if (!ctx) {
    throw new Error("useAppStore must be used inside <AppStoreProvider>.");
  }
  return ctx;
}

export function formatGlucose(valueMgDl: number, unit: GlucoseUnit) {
  if (unit === "mg/dL") return `${valueMgDl} mg/dL`;
  const mmol = valueMgDl / 18;
  return `${mmol.toFixed(1)} mmol/L`;
}
