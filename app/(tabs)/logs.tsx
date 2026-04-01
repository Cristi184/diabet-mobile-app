import DateTimePicker from "@react-native-community/datetimepicker";
import { format } from "date-fns";
import { ro } from "date-fns/locale";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
    Alert,
    Platform,
    Pressable,
    StyleSheet,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";

import { router, useLocalSearchParams } from "expo-router";

import { DetailDrawer } from "@/components/detail-drawer";
import ParallaxScrollView from "@/components/parallax-scroll-view";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { Colors } from "@/constants/theme";
import { useAuth } from "@/contexts/auth";
import { useSubscription } from "@/contexts/subscription";
import { useColorScheme } from "@/hooks/use-color-scheme";
import {
    labAIAPI,
    mealAIAPI,
    storageAPI,
    type AIDetectedLabResult,
} from "@/lib/api";
import {
    formatGlucose,
    InsulinType,
    MealTag,
    TreatmentType,
    useAppStore,
} from "@/store/app-store";
import { formatDateTime } from "@/utils/datetime";
import { toastError, toastSuccess } from "@/utils/toast";
import * as FileSystem from "expo-file-system/legacy";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";

let SpeechRecognitionPackage: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  SpeechRecognitionPackage = require("expo-speech-recognition");
} catch {
  SpeechRecognitionPackage = null;
}

const ExpoSpeechRecognitionModule = SpeechRecognitionPackage
  ?.ExpoSpeechRecognitionModule ?? {
  stop: () => {},
  start: () => {},
  isRecognitionAvailable: async () => false,
  requestPermissionsAsync: async () => ({ granted: false }),
};

const useSpeechRecognitionEvent: (
  eventName: string,
  listener: (event: any) => void,
) => void = SpeechRecognitionPackage?.useSpeechRecognitionEvent ?? (() => {});

// Note: DateTimePicker is native-focused; on web we keep a simple text fallback input.
const NativeDateTimePicker = Platform.OS === "web" ? null : DateTimePicker;

const GLUCOSE_MEALS: MealTag[] = [
  "Fasting",
  "Before meal",
  "After meal",
  "Bedtime",
];

function mealTagLabel(tag: MealTag) {
  switch (tag) {
    case "Fasting":
      return "Nemâncat";
    case "Before meal":
      return "Înainte de masă";
    case "After meal":
      return "După masă";
    case "Bedtime":
      return "La culcare";
    default:
      return tag;
  }
}
const SECTION_TABS = ["glucose", "meals", "labs", "treatment", "plan"] as const;
type SectionTab = (typeof SECTION_TABS)[number];

function parseNumber(text: string) {
  const n = Number(text.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function coerceNullableNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    // Handle common AI outputs like "25 g", "~450", "450kcal"
    const cleaned = value
      .trim()
      .replace(",", ".")
      .replace(/[^0-9.\-]/g, "");
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export default function LogsScreen() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const { hasHealthDataConsent } = useAuth();
  const { checkAndConsume, aiMealUsesLeft, isSubscribed } = useSubscription();
  const {
    unit,
    hydrationError,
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
  } = useAppStore();

  const colorScheme = useColorScheme() ?? "light";
  const tint = Colors[colorScheme].tint;

  const [activeTab, setActiveTab] = useState<SectionTab>("glucose");
  const PAGE_SIZE = 10;
  const [glucoseLimit, setGlucoseLimit] = useState(PAGE_SIZE);
  const [mealsLimit, setMealsLimit] = useState(PAGE_SIZE);
  const [mealsInfoDrawerOpen, setMealsInfoDrawerOpen] = useState(false);
  const [labsLimit, setLabsLimit] = useState(PAGE_SIZE);
  const [treatmentsLimit, setTreatmentsLimit] = useState(PAGE_SIZE);
  const [planItemsLimit, setPlanItemsLimit] = useState(PAGE_SIZE);

  // Glucose form state
  const glucoseValueRef = useRef<TextInput>(null);
  const [glucoseSaving, setGlucoseSaving] = useState(false);
  const [glucoseDeletingId, setGlucoseDeletingId] = useState<string | null>(
    null,
  );
  const [glucoseInfoDrawerOpen, setGlucoseInfoDrawerOpen] = useState(false);
  const [glucoseValueText, setGlucoseValueText] = useState("");
  const [glucoseMeal, setGlucoseMeal] = useState<MealTag>("Fasting");
  const [glucoseMealManuallySet, setGlucoseMealManuallySet] = useState(false);
  const [glucoseNote, setGlucoseNote] = useState("");
  const [glucoseDatePart, setGlucoseDatePart] = useState<Date | null>(null);
  const [glucoseTimePart, setGlucoseTimePart] = useState<Date | null>(null);
  const [showGlucoseDatePicker, setShowGlucoseDatePicker] = useState(false);
  const [showGlucoseTimePicker, setShowGlucoseTimePicker] = useState(false);
  // Web fallback only (two inputs)
  const [glucoseDateText, setGlucoseDateText] = useState(""); // YYYY-MM-DD (optional)
  const [glucoseTimeText, setGlucoseTimeText] = useState(""); // HH:mm (optional)
  const [glucoseDateTimeError, setGlucoseDateTimeError] = useState<
    string | null
  >(null);
  const glucosePlaceholder = unit === "mg/dL" ? "e.g. 110" : "e.g. 6.1";
  const parsedGlucose = useMemo(
    () => parseNumber(glucoseValueText),
    [glucoseValueText],
  );
  const canAddGlucose = parsedGlucose != null && parsedGlucose > 0;

  function formatDateInput(d: Date) {
    return format(d, "yyyy-MM-dd", { locale: ro });
  }
  function formatTimeInput(d: Date) {
    return format(d, "HH:mm", { locale: ro });
  }
  function parseTimeToDate(timeStr: string): Date {
    const t = timeStr.trim();
    const m = t.match(/^(\d{1,2}):(\d{2})$/);
    if (m) {
      const d = new Date();
      d.setHours(Number(m[1]), Number(m[2]), 0, 0);
      return d;
    }
    const d = new Date();
    d.setHours(8, 0, 0, 0);
    return d;
  }
  const DEFAULT_TIMES = ["08:00", "12:00", "18:00", "20:00", "22:00", "06:00"];
  function parseTimeOfDayToArray(timeOfDay: string): string[] {
    if (!timeOfDay.trim()) return ["08:00"];
    const parts = timeOfDay
      .split(/[,;]+/)
      .map((s) => s.trim().replace(/\s/g, ""));
    const valid = parts.filter((s) => /^\d{1,2}:\d{2}$/.test(s));
    return valid.length > 0 ? valid : ["08:00"];
  }

  function parseDateTimeFromPartsOrNull(
    dateText: string,
    timeText: string,
  ): number | null {
    const d = dateText.trim();
    const t = timeText.trim();
    if (!d && !t) return null;

    const now = new Date();

    let year = now.getFullYear();
    let month = now.getMonth() + 1;
    let day = now.getDate();
    if (d) {
      const m = d.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) return NaN;
      year = Number(m[1]);
      month = Number(m[2]);
      day = Number(m[3]);
    }

    let hour = now.getHours();
    let minute = now.getMinutes();
    if (t) {
      const m = t.match(/^(\d{1,2}):(\d{2})$/);
      if (!m) return NaN;
      hour = Number(m[1]);
      minute = Number(m[2]);
    }

    if (month < 1 || month > 12) return NaN;
    if (day < 1 || day > 31) return NaN;
    if (hour < 0 || hour > 23) return NaN;
    if (minute < 0 || minute > 59) return NaN;

    const dt = new Date(year, month - 1, day, hour, minute, 0, 0);
    return dt.getTime();
  }

  function mergedTimestampOrNull(): number | null {
    // If user didn't touch either, keep "now" behavior (return null => store uses now).
    if (!glucoseDatePart && !glucoseTimePart) return null;

    const now = new Date();
    const baseDate = glucoseDatePart ?? now;
    const baseTime = glucoseTimePart ?? now;

    const merged = new Date(
      baseDate.getFullYear(),
      baseDate.getMonth(),
      baseDate.getDate(),
      baseTime.getHours(),
      baseTime.getMinutes(),
      0,
      0,
    );
    return merged.getTime();
  }

  function mergedTimestampOrNullFromParts(
    datePart: Date | null,
    timePart: Date | null,
  ): number | null {
    if (!datePart && !timePart) return null;
    const now = new Date();
    const baseDate = datePart ?? now;
    const baseTime = timePart ?? now;
    return new Date(
      baseDate.getFullYear(),
      baseDate.getMonth(),
      baseDate.getDate(),
      baseTime.getHours(),
      baseTime.getMinutes(),
      0,
      0,
    ).getTime();
  }

  // Meal form state
  const [mealName, setMealName] = useState("");
  const [mealCarbsText, setMealCarbsText] = useState("");
  const [mealProteinText, setMealProteinText] = useState("");
  const [mealCaloriesText, setMealCaloriesText] = useState("");
  const [mealNote, setMealNote] = useState("");
  const [mealAiText, setMealAiText] = useState("");
  const [mealAiLoading, setMealAiLoading] = useState(false);
  const [mealAiError, setMealAiError] = useState<string | null>(null);
  const [mealAiListening, setMealAiListening] = useState(false);
  const lastSpeechTranscriptRef = useRef<string | null>(null);
  const committedSpeechRef = useRef<string>("");

  useSpeechRecognitionEvent("start", () => {
    setMealAiListening(true);
    lastSpeechTranscriptRef.current = null;
  });
  useSpeechRecognitionEvent("end", () => setMealAiListening(false));
  useSpeechRecognitionEvent("result", (e) => {
    const t = e.results?.[0]?.transcript?.trim() ?? "";
    if (e.isFinal) {
      if (!t || lastSpeechTranscriptRef.current === t) return;
      lastSpeechTranscriptRef.current = t;
      const base = committedSpeechRef.current.trim();
      committedSpeechRef.current = base ? `${base} ${t}` : t;
      setMealAiText(committedSpeechRef.current);
    } else {
      const base = committedSpeechRef.current.trim();
      setMealAiText(base ? `${base} ${t}` : t);
    }
  });
  useSpeechRecognitionEvent("error", (e) => {
    setMealAiListening(false);
    if (e.error !== "aborted")
      setMealAiError(e.message || "Eroare recunoaștere vocală.");
  });
  const [mealPhotoUri, setMealPhotoUri] = useState<string | null>(null);
  const [mealDatePart, setMealDatePart] = useState<Date | null>(null);
  const [mealTimePart, setMealTimePart] = useState<Date | null>(null);
  const [showMealDatePicker, setShowMealDatePicker] = useState(false);
  const [showMealTimePicker, setShowMealTimePicker] = useState(false);
  const [mealDateText, setMealDateText] = useState(""); // web fallback
  const [mealTimeText, setMealTimeText] = useState(""); // web fallback
  const [mealDateTimeError, setMealDateTimeError] = useState<string | null>(
    null,
  );
  const [mealPhotoError, setMealPhotoError] = useState<string | null>(null);
  const [mealSaving, setMealSaving] = useState(false);
  const [mealDeletingId, setMealDeletingId] = useState<string | null>(null);
  const [mealDetailOpen, setMealDetailOpen] = useState(false);
  const [selectedMealId, setSelectedMealId] = useState<string | null>(null);
  const [planItemDetailOpen, setPlanItemDetailOpen] = useState(false);
  const [selectedPlanItemId, setSelectedPlanItemId] = useState<string | null>(
    null,
  );
  const [planItemEditing, setPlanItemEditing] = useState(false);
  const [planItemEditName, setPlanItemEditName] = useState("");
  const [planItemEditType, setPlanItemEditType] = useState<
    "insulin" | "medication" | "other"
  >("medication");
  const [planItemEditDosage, setPlanItemEditDosage] = useState("");
  const [planItemEditFrequencyNum, setPlanItemEditFrequencyNum] = useState(1);
  const [planItemEditTimes, setPlanItemEditTimes] = useState<string[]>([
    "08:00",
  ]);
  const [planItemEditTimePickerIndex, setPlanItemEditTimePickerIndex] =
    useState<number | null>(null);
  const [planItemEditTimePart, setPlanItemEditTimePart] = useState<Date | null>(
    null,
  );
  const [planItemEditInstructions, setPlanItemEditInstructions] = useState("");
  const [planItemSaving, setPlanItemSaving] = useState(false);
  const [showPlanItemEditTimePicker, setShowPlanItemEditTimePicker] =
    useState(false);

  const [planItemAddOpen, setPlanItemAddOpen] = useState(false);
  const [planInfoDrawerOpen, setPlanInfoDrawerOpen] = useState(false);
  const [planItemAddName, setPlanItemAddName] = useState("");
  const [planItemAddType, setPlanItemAddType] = useState<
    "insulin" | "medication" | "other"
  >("medication");
  const [planItemAddDosage, setPlanItemAddDosage] = useState("");
  const [planItemAddFrequencyNum, setPlanItemAddFrequencyNum] = useState(1);
  const [planItemAddTimes, setPlanItemAddTimes] = useState<string[]>(["08:00"]);
  const [planItemAddTimePickerIndex, setPlanItemAddTimePickerIndex] = useState<
    number | null
  >(null);
  const [planItemAddTimePart, setPlanItemAddTimePart] = useState<Date | null>(
    null,
  );
  const [planItemAddInstructions, setPlanItemAddInstructions] = useState("");
  const [planItemAddSaving, setPlanItemAddSaving] = useState(false);
  const [showPlanItemAddTimePicker, setShowPlanItemAddTimePicker] =
    useState(false);

  const selectedMeal = useMemo(() => {
    if (!selectedMealId) return null;
    return meals.find((m) => m.id === selectedMealId) ?? null;
  }, [selectedMealId, meals]);

  const selectedPlanItem = useMemo(() => {
    if (!selectedPlanItemId) return null;
    return planItems.find((p) => p.id === selectedPlanItemId) ?? null;
  }, [selectedPlanItemId, planItems]);
  const parsedCarbs = useMemo(
    () => parseNumber(mealCarbsText),
    [mealCarbsText],
  );
  const parsedProtein = useMemo(
    () => parseNumber(mealProteinText),
    [mealProteinText],
  );
  const parsedCalories = useMemo(
    () => parseNumber(mealCaloriesText),
    [mealCaloriesText],
  );
  const canAddMeal =
    parsedCarbs != null &&
    parsedCarbs >= 0 &&
    (mealName.trim().length > 0 || parsedCarbs > 0);

  // Lab form state
  const [labTestName, setLabTestName] = useState("");
  const [labValue, setLabValue] = useState("");
  const [labNotes, setLabNotes] = useState("");
  const canAddLab = labTestName.trim().length > 0 && labValue.trim().length > 0;
  const [labImages, setLabImages] = useState<{ uri: string; id: string }[]>([]);
  const [labAiResults, setLabAiResults] = useState<AIDetectedLabResult[]>([]);
  const [labAiLoading, setLabAiLoading] = useState(false);
  const [labAiError, setLabAiError] = useState<string | null>(null);
  const [labSaving, setLabSaving] = useState(false);
  const [labDeletingId, setLabDeletingId] = useState<string | null>(null);

  // Treatment form state
  const [treatmentType, setTreatmentType] = useState<TreatmentType>("insulin");
  const [insulinType, setInsulinType] = useState<InsulinType>("basal");
  const [medicationName, setMedicationName] = useState("");
  const [doseText, setDoseText] = useState("");
  const [treatmentNotes, setTreatmentNotes] = useState("");
  const [treatmentDatePart, setTreatmentDatePart] = useState<Date | null>(null);
  const [treatmentTimePart, setTreatmentTimePart] = useState<Date | null>(null);
  const [showTreatmentDatePicker, setShowTreatmentDatePicker] = useState(false);
  const [showTreatmentTimePicker, setShowTreatmentTimePicker] = useState(false);
  const [treatmentDateText, setTreatmentDateText] = useState(""); // web fallback
  const [treatmentTimeText, setTreatmentTimeText] = useState(""); // web fallback
  const [treatmentSaving, setTreatmentSaving] = useState(false);
  const [treatmentDeletingId, setTreatmentDeletingId] = useState<string | null>(
    null,
  );
  const [treatmentInfoDrawerOpen, setTreatmentInfoDrawerOpen] = useState(false);
  const [treatmentDateTimeError, setTreatmentDateTimeError] = useState<
    string | null
  >(null);
  const parsedDose = useMemo(() => parseNumber(doseText), [doseText]);
  const canAddTreatment =
    parsedDose != null &&
    parsedDose > 0 &&
    (treatmentType === "insulin" || medicationName.trim().length > 0);

  useEffect(() => {
    const requested = (params.tab ?? "").toString();
    if (SECTION_TABS.includes(requested as SectionTab)) {
      setActiveTab(requested as SectionTab);
    }
  }, [params.tab]);

  useEffect(() => {
    // Optional deep-link preselect:
    // /(tabs)/logs?tab=glucose&mealTag=After%20meal
    if (activeTab !== "glucose") return;
    const raw = (params as any)?.mealTag?.toString?.() ?? "";
    const candidate = raw.trim();
    if (!candidate) return;
    if ((GLUCOSE_MEALS as readonly string[]).includes(candidate)) {
      setGlucoseMeal(candidate as MealTag);
      setGlucoseMealManuallySet(true);
    }
  }, [params, activeTab]);

  useEffect(() => {
    // If there's a logged meal 10 min–3h ago, default context to "După masă".
    // Helps older users: fewer taps / less thinking.
    if (activeTab !== "glucose") return;
    if (glucoseMealManuallySet) return;
    const now = Date.now();
    const lastMealTs = meals.reduce((max, m) => Math.max(max, m.timestamp), 0);
    if (!lastMealTs) return;
    const diffMs = now - lastMealTs;
    const minMs = 10 * 60 * 1000;
    const maxMs = 3 * 60 * 60 * 1000;
    if (diffMs >= minMs && diffMs <= maxMs) {
      setGlucoseMeal("After meal");
    }
  }, [activeTab, meals, glucoseMealManuallySet]);

  useEffect(() => {
    // Deep-link focus from notifications: /(tabs)/logs?tab=glucose&focus=value
    const focus = (params as any)?.focus?.toString?.() ?? "";
    if (focus === "value" && activeTab === "glucose") {
      const t = setTimeout(() => glucoseValueRef.current?.focus?.(), 250);
      return () => clearTimeout(t);
    }
  }, [params, activeTab]);

  // Reset pagination when switching sections (keeps UX predictable).
  useEffect(() => {
    setGlucoseLimit(PAGE_SIZE);
    setMealsLimit(PAGE_SIZE);
    setLabsLimit(PAGE_SIZE);
    setTreatmentsLimit(PAGE_SIZE);
    setPlanItemsLimit(PAGE_SIZE);
  }, [activeTab]);

  if (hasHealthDataConsent === false) {
    return (
      <ThemedView
        style={{ flex: 1, padding: 24, justifyContent: "center", gap: 16 }}
      >
        <ThemedText type="title">Consimțământ necesar</ThemedText>
        <ThemedText style={{ opacity: 0.9 }}>
          Pentru a folosi jurnalele (glucoză, mese, analize, tratament) trebuie
          să accepți procesarea datelor de sănătate. Dacă ai retras
          consimțământul, nu mai putem procesa date noi; înregistrările
          existente pot rămâne vizibile doar în citire sau blocate conform
          politicii.
        </ThemedText>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => router.push("/(tabs)/settings")}
          style={[styles.consentCta, { borderColor: tint }]}
        >
          <ThemedText style={{ color: tint, fontWeight: "700" }}>
            Mergi la Setări → Consimțământ
          </ThemedText>
        </TouchableOpacity>
      </ThemedView>
    );
  }

  return (
    <ParallaxScrollView
      headerBackgroundColor={{ light: "#F2F6FF", dark: "#0F1624" }}
      headerImage={
        <View style={styles.header}>
          <View style={styles.headerRow}>
            <IconSymbol size={44} name="list.bullet" color={tint} />
            <View style={{ flex: 1 }}>
              <ThemedText type="title">Jurnale</ThemedText>
              <ThemedText style={{ opacity: 0.8 }}>
                Glucoză · Mese · Analize · Tratament · Plan de notificari
              </ThemedText>
            </View>
          </View>
        </View>
      }
    >
      {hydrationError ? (
        <ThemedView style={styles.errorCard}>
          <ThemedText type="defaultSemiBold" style={{ marginBottom: 6 }}>
            Nu pot încărca datele din backend
          </ThemedText>
          <ThemedText style={styles.errorText}>{hydrationError}</ThemedText>
        </ThemedView>
      ) : null}
      <ThemedView style={styles.card}>
        <ThemedText type="subtitle">Secțiuni</ThemedText>
        <View style={styles.pills}>
          {SECTION_TABS.map((tab) => {
            const active = tab === activeTab;
            const label =
              tab === "glucose"
                ? "Glucoză"
                : tab === "meals"
                  ? "Mese"
                  : tab === "labs"
                    ? "Analize"
                    : tab === "treatment"
                      ? "Tratament"
                      : "Plan de notificari";
            return (
              <TouchableOpacity
                key={tab}
                accessibilityRole="button"
                onPress={() => setActiveTab(tab)}
                style={[
                  styles.pill,
                  {
                    borderColor: tint,
                    backgroundColor: active ? tint : "transparent",
                  },
                ]}
              >
                <ThemedText
                  style={{ color: active ? "white" : tint, fontWeight: "700" }}
                >
                  {label}
                </ThemedText>
              </TouchableOpacity>
            );
          })}
        </View>
      </ThemedView>

      {activeTab === "glucose" ? (
        <>
          <ThemedView style={styles.card}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <ThemedText type="subtitle">Glucoză</ThemedText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cum se folosește secțiunea Glucoză"
                onPress={() => setGlucoseInfoDrawerOpen(true)}
                style={({ pressed }) => ({
                  paddingVertical: 6,
                  paddingHorizontal: 10,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <ThemedText style={{ color: tint, fontWeight: "600" }}>
                  Info
                </ThemedText>
              </Pressable>
            </View>

            <View style={[styles.row, { marginTop: 12 }]}>
              <View style={{ flex: 1 }}>
                <ThemedText style={styles.label}>Glucoză ({unit})</ThemedText>
                <TextInput
                  ref={glucoseValueRef}
                  value={glucoseValueText}
                  onChangeText={setGlucoseValueText}
                  keyboardType="decimal-pad"
                  placeholder={glucosePlaceholder.replace("e.g.", "ex:")}
                  placeholderTextColor="rgba(127,127,127,0.7)"
                  style={[
                    styles.input,
                    {
                      color: Colors[colorScheme].text,
                      borderColor: "rgba(127,127,127,0.25)",
                    },
                  ]}
                />
              </View>
            </View>

            <ThemedText style={styles.label}>Context</ThemedText>
            <View style={styles.pills}>
              {GLUCOSE_MEALS.map((m) => {
                const active = m === glucoseMeal;
                return (
                  <TouchableOpacity
                    key={m}
                    accessibilityRole="button"
                    onPress={() => {
                      setGlucoseMealManuallySet(true);
                      setGlucoseMeal(m);
                    }}
                    style={[
                      styles.pill,
                      {
                        borderColor: tint,
                        backgroundColor: active ? tint : "transparent",
                      },
                    ]}
                  >
                    <ThemedText
                      style={{
                        color: active ? "white" : tint,
                        fontWeight: "700",
                      }}
                    >
                      {mealTagLabel(m)}
                    </ThemedText>
                  </TouchableOpacity>
                );
              })}
            </View>

            <ThemedText style={styles.label}>Notă (opțional)</ThemedText>
            <TextInput
              value={glucoseNote}
              onChangeText={setGlucoseNote}
              placeholder="ex: plimbare după cină"
              placeholderTextColor="rgba(127,127,127,0.7)"
              style={[
                styles.input,
                {
                  color: Colors[colorScheme].text,
                  borderColor: "rgba(127,127,127,0.25)",
                },
              ]}
            />

            <ThemedText style={styles.label}>Data (opțional)</ThemedText>
            {Platform.OS === "web" || !NativeDateTimePicker ? (
              <TextInput
                value={glucoseDateText}
                onChangeText={(t) => {
                  setGlucoseDateText(t);
                  if (glucoseDateTimeError) setGlucoseDateTimeError(null);
                }}
                placeholder="YYYY-MM-DD (ex: 2025-12-30)"
                placeholderTextColor="rgba(127,127,127,0.7)"
                autoCapitalize="none"
                style={[
                  styles.input,
                  {
                    color: Colors[colorScheme].text,
                    borderColor: "rgba(127,127,127,0.25)",
                  },
                ]}
              />
            ) : (
              <>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => {
                    setGlucoseDatePart((prev) => prev ?? new Date());
                    setShowGlucoseDatePicker(true);
                  }}
                  style={[
                    styles.input,
                    {
                      justifyContent: "center",
                      borderColor: "rgba(127,127,127,0.25)",
                      backgroundColor: "transparent",
                    },
                  ]}
                >
                  <ThemedText style={{ color: Colors[colorScheme].text }}>
                    {formatDateInput(glucoseDatePart ?? new Date())}
                  </ThemedText>
                </TouchableOpacity>
                {showGlucoseDatePicker ? (
                  <View style={{ marginTop: 6 }}>
                    <NativeDateTimePicker
                      value={glucoseDatePart ?? new Date()}
                      mode="date"
                      display={Platform.OS === "ios" ? "spinner" : "default"}
                      onChange={(event: any, selected?: Date) => {
                        if (Platform.OS === "android") {
                          setShowGlucoseDatePicker(false);
                          if (event?.type === "dismissed") return;
                        }
                        if (selected) setGlucoseDatePart(selected);
                      }}
                    />
                    {Platform.OS === "ios" ? (
                      <TouchableOpacity
                        accessibilityRole="button"
                        onPress={() => setShowGlucoseDatePicker(false)}
                        style={[
                          styles.secondaryButton,
                          { borderColor: tint, marginTop: 8 },
                        ]}
                      >
                        <ThemedText
                          style={[styles.secondaryButtonText, { color: tint }]}
                        >
                          Gata
                        </ThemedText>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : null}
              </>
            )}

            <ThemedText style={styles.label}>Ora (opțional)</ThemedText>
            {Platform.OS === "web" || !NativeDateTimePicker ? (
              <TextInput
                value={glucoseTimeText}
                onChangeText={(t) => {
                  setGlucoseTimeText(t);
                  if (glucoseDateTimeError) setGlucoseDateTimeError(null);
                }}
                placeholder="HH:mm (ex: 08:30)"
                placeholderTextColor="rgba(127,127,127,0.7)"
                autoCapitalize="none"
                style={[
                  styles.input,
                  {
                    color: Colors[colorScheme].text,
                    borderColor: "rgba(127,127,127,0.25)",
                  },
                ]}
              />
            ) : (
              <>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => {
                    setGlucoseTimePart((prev) => prev ?? new Date());
                    setShowGlucoseTimePicker(true);
                  }}
                  style={[
                    styles.input,
                    {
                      justifyContent: "center",
                      borderColor: "rgba(127,127,127,0.25)",
                      backgroundColor: "transparent",
                    },
                  ]}
                >
                  <ThemedText style={{ color: Colors[colorScheme].text }}>
                    {formatTimeInput(glucoseTimePart ?? new Date())}
                  </ThemedText>
                </TouchableOpacity>
                {showGlucoseTimePicker ? (
                  <View style={{ marginTop: 6 }}>
                    <NativeDateTimePicker
                      value={glucoseTimePart ?? new Date()}
                      mode="time"
                      display={Platform.OS === "ios" ? "spinner" : "default"}
                      onChange={(event: any, selected?: Date) => {
                        if (Platform.OS === "android") {
                          setShowGlucoseTimePicker(false);
                          if (event?.type === "dismissed") return;
                        }
                        if (selected) setGlucoseTimePart(selected);
                      }}
                    />
                    {Platform.OS === "ios" ? (
                      <TouchableOpacity
                        accessibilityRole="button"
                        onPress={() => setShowGlucoseTimePicker(false)}
                        style={[
                          styles.secondaryButton,
                          { borderColor: tint, marginTop: 8 },
                        ]}
                      >
                        <ThemedText
                          style={[styles.secondaryButtonText, { color: tint }]}
                        >
                          Gata
                        </ThemedText>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : null}
              </>
            )}

            {glucoseDateTimeError ? (
              <ThemedText style={{ color: "#ef4444", fontWeight: "700" }}>
                {glucoseDateTimeError}
              </ThemedText>
            ) : null}

            <TouchableOpacity
              accessibilityRole="button"
              disabled={!canAddGlucose || glucoseSaving}
              onPress={() => {
                (async () => {
                  if (!parsedGlucose) return;
                  const ts =
                    Platform.OS === "web" || !NativeDateTimePicker
                      ? parseDateTimeFromPartsOrNull(
                          glucoseDateText,
                          glucoseTimeText,
                        )
                      : mergedTimestampOrNull();

                  if (
                    (Platform.OS === "web" || !NativeDateTimePicker) &&
                    ts != null &&
                    Number.isNaN(ts)
                  ) {
                    setGlucoseDateTimeError(
                      "Te rog introdu o dată/oră validă (YYYY-MM-DD și HH:mm).",
                    );
                    return;
                  }
                  setGlucoseDateTimeError(null);

                  try {
                    setGlucoseSaving(true);
                    await addEntry({
                      value: parsedGlucose,
                      unit,
                      meal: glucoseMeal,
                      note: glucoseNote,
                      timestamp: ts ?? undefined,
                    });
                    toastSuccess("Citire adăugată.");
                    setGlucoseValueText("");
                    setGlucoseNote("");
                    setGlucoseDateText("");
                    setGlucoseTimeText("");
                    setGlucoseDatePart(null);
                    setGlucoseTimePart(null);
                    setShowGlucoseDatePicker(false);
                    setShowGlucoseTimePicker(false);
                  } catch (e: any) {
                    toastError(e?.message || "Nu s-a putut adăuga citirea.");
                  } finally {
                    setGlucoseSaving(false);
                  }
                })();
              }}
              style={[
                styles.primaryButton,
                {
                  backgroundColor: tint,
                  opacity: canAddGlucose && !glucoseSaving ? 1 : 0.5,
                },
              ]}
            >
              <ThemedText style={styles.primaryButtonText}>
                {glucoseSaving ? "Se salvează…" : "Adaugă"}
              </ThemedText>
            </TouchableOpacity>
          </ThemedView>

          <ThemedView style={styles.card}>
            <ThemedText type="subtitle">Istoric glucoză</ThemedText>
            {entries.length === 0 ? (
              <ThemedText style={{ opacity: 0.8 }}>
                Nu există încă citiri.
              </ThemedText>
            ) : (
              <View style={{ gap: 10 }}>
                {entries.slice(0, glucoseLimit).map((item, idx) => (
                  <View key={item.id} style={{ gap: 10 }}>
                    {idx === 0 ? null : <View style={styles.separator} />}
                    <View style={styles.entryRow}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <ThemedText type="defaultSemiBold">
                          {formatGlucose(item.valueMgDl, unit)}
                          {item.meal ? ` · ${item.meal}` : ""}
                        </ThemedText>
                        <ThemedText style={{ opacity: 0.7 }}>
                          {formatDateTime(item.timestamp)}
                        </ThemedText>
                        {item.note ? (
                          <ThemedText style={{ opacity: 0.85 }}>
                            {item.note}
                          </ThemedText>
                        ) : null}
                      </View>
                      <TouchableOpacity
                        accessibilityRole="button"
                        disabled={glucoseDeletingId === item.id}
                        onPress={() => {
                          (async () => {
                            try {
                              setGlucoseDeletingId(item.id);
                              await removeEntry(item.id);
                              toastSuccess("Citire ștearsă.");
                            } catch (e: any) {
                              toastError(
                                e?.message || "Nu s-a putut șterge citirea.",
                              );
                            } finally {
                              setGlucoseDeletingId((cur) =>
                                cur === item.id ? null : cur,
                              );
                            }
                          })();
                        }}
                        style={[
                          styles.deleteButton,
                          { borderColor: "rgba(127,127,127,0.25)" },
                        ]}
                      >
                        <ThemedText style={{ color: Colors[colorScheme].text }}>
                          {glucoseDeletingId === item.id
                            ? "Se șterge…"
                            : "Șterge"}
                        </ThemedText>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}

                {glucoseLimit < entries.length ? (
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() =>
                      setGlucoseLimit((n) =>
                        Math.min(entries.length, n + PAGE_SIZE),
                      )
                    }
                    style={[
                      styles.secondaryButton,
                      { borderColor: tint, marginTop: 10 },
                    ]}
                  >
                    <ThemedText
                      style={[styles.secondaryButtonText, { color: tint }]}
                    >
                      Încarcă mai multe ({glucoseLimit}/{entries.length})
                    </ThemedText>
                  </TouchableOpacity>
                ) : (
                  <ThemedText style={{ opacity: 0.7, marginTop: 10 }}>
                    Afișate {Math.min(entries.length, glucoseLimit)} din{" "}
                    {entries.length}
                  </ThemedText>
                )}
              </View>
            )}
          </ThemedView>
        </>
      ) : null}

      {activeTab === "meals" ? (
        <>
          <ThemedView style={styles.card}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <ThemedText type="subtitle">Mese</ThemedText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cum se folosește secțiunea Mese"
                onPress={() => setMealsInfoDrawerOpen(true)}
                style={({ pressed }) => ({
                  paddingVertical: 6,
                  paddingHorizontal: 10,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <ThemedText style={{ color: tint, fontWeight: "600" }}>
                  Info
                </ThemedText>
              </Pressable>
            </View>

            <ThemedView
              style={[
                styles.aiCard,
                {
                  marginTop: 12,
                  backgroundColor:
                    colorScheme === "dark"
                      ? "rgba(168, 85, 247, 0.10)"
                      : "rgba(168, 85, 247, 0.06)",
                  borderColor:
                    colorScheme === "dark"
                      ? "rgba(168, 85, 247, 0.25)"
                      : "rgba(168, 85, 247, 0.22)",
                },
              ]}
            >
              <View style={styles.aiHeaderRow}>
                <IconSymbol
                  size={22}
                  name="sparkles"
                  color={colorScheme === "dark" ? "#d8b4fe" : "#7c3aed"}
                />
                <View style={{ flex: 1 }}>
                  <ThemedText type="defaultSemiBold" style={{ fontSize: 16 }}>
                    Interpretează cu AI
                  </ThemedText>
                  <ThemedText style={{ opacity: 0.75 }}>
                    Din descriere, din poză (galerie/cameră) sau ambele.
                  </ThemedText>
                  {!isSubscribed && (
                    <ThemedText style={{ fontSize: 13, opacity: 0.6, marginTop: 2 }}>
                      {aiMealUsesLeft > 0
                        ? `${aiMealUsesLeft} utilizări gratuite rămase`
                        : "Utilizări gratuite epuizate · Abonează-te"}
                    </ThemedText>
                  )}
                </View>
              </View>

              <ThemedText style={styles.aiMiniLabel}>
                Descriere (opțional)
              </ThemedText>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "flex-start",
                  gap: 8,
                }}
              >
                <TextInput
                  value={mealAiText}
                  onChangeText={(t) => {
                    setMealAiText(t);
                    if (mealAiError) setMealAiError(null);
                  }}
                  placeholder={
                    mealAiListening
                      ? "Vorbește… (apasă stop când ai terminat)"
                      : "ex: «Prânz: paste + salată, ~70g carbo» sau apasă microfon"
                  }
                  placeholderTextColor="rgba(127,127,127,0.7)"
                  style={[
                    styles.input,
                    {
                      flex: 1,
                      color: Colors[colorScheme].text,
                      borderColor: "rgba(127,127,127,0.25)",
                      backgroundColor:
                        colorScheme === "dark"
                          ? "rgba(255,255,255,0.06)"
                          : "rgba(255,255,255,0.35)",
                    },
                  ]}
                  multiline
                />
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={
                    mealAiListening
                      ? "Oprește recunoașterea vocală"
                      : "Pornește microfon pentru descriere"
                  }
                  onPress={async () => {
                    if (mealAiListening) {
                      ExpoSpeechRecognitionModule.stop();
                      return;
                    }
                    setMealAiError(null);
                    try {
                      const available =
                        await ExpoSpeechRecognitionModule.isRecognitionAvailable();
                      if (!available) {
                        setMealAiError(
                          "Recunoașterea vocală nu e disponibilă pe acest dispozitiv.",
                        );
                        return;
                      }
                      const perm =
                        await ExpoSpeechRecognitionModule.requestPermissionsAsync();
                      if (!perm.granted) {
                        setMealAiError("Permisiune microfon refuzată.");
                        return;
                      }
                      committedSpeechRef.current = mealAiText;
                      ExpoSpeechRecognitionModule.start({
                        lang: "ro-RO",
                        interimResults: true,
                        continuous: false,
                      });
                    } catch (err) {
                      setMealAiError(
                        (err as Error)?.message ||
                          "Nu s-a putut porni microfonul.",
                      );
                    }
                  }}
                  style={[
                    styles.input,
                    {
                      width: 48,
                      minHeight: 48,
                      alignItems: "center",
                      justifyContent: "center",
                      borderColor: mealAiListening
                        ? "#b91c1c"
                        : "rgba(127,127,127,0.25)",
                      backgroundColor: mealAiListening
                        ? "rgba(185,28,28,0.15)"
                        : colorScheme === "dark"
                          ? "rgba(255,255,255,0.06)"
                          : "rgba(255,255,255,0.35)",
                    },
                  ]}
                >
                  <IconSymbol
                    size={24}
                    name={mealAiListening ? "stop.circle.fill" : "mic.fill"}
                    color={mealAiListening ? "#b91c1c" : tint}
                  />
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Șterge tot textul din descriere"
                  onPress={() => {
                    setMealAiText("");
                    committedSpeechRef.current = "";
                    lastSpeechTranscriptRef.current = null;
                    if (mealAiError) setMealAiError(null);
                  }}
                  style={[
                    styles.input,
                    {
                      width: 48,
                      minHeight: 48,
                      alignItems: "center",
                      justifyContent: "center",
                      borderColor: "rgba(127,127,127,0.25)",
                      backgroundColor:
                        colorScheme === "dark"
                          ? "rgba(255,255,255,0.06)"
                          : "rgba(255,255,255,0.35)",
                    },
                  ]}
                >
                  <IconSymbol
                    size={22}
                    name="trash.fill"
                    color="rgba(127,127,127,0.9)"
                  />
                </TouchableOpacity>
              </View>

              <ThemedText style={styles.aiMiniLabel}>
                Poză (opțional)
              </ThemedText>
              <View style={styles.aiActionsRow}>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={async () => {
                    setMealPhotoError(null);
                    const perm =
                      await ImagePicker.requestMediaLibraryPermissionsAsync();
                    if (!perm.granted) {
                      setMealPhotoError("Permisiune refuzată pentru galerie.");
                      return;
                    }
                    const result = await ImagePicker.launchImageLibraryAsync({
                      mediaTypes: "images",
                      allowsMultipleSelection: false,
                      quality: 0.85,
                    });
                    if (result.canceled) return;
                    const uri = result.assets[0]?.uri;
                    if (uri) setMealPhotoUri(uri);
                  }}
                  style={[
                    styles.secondaryButton,
                    { borderColor: tint, flex: 1 },
                  ]}
                >
                  <ThemedText
                    style={[styles.secondaryButtonText, { color: tint }]}
                  >
                    Alege din galerie
                  </ThemedText>
                </TouchableOpacity>

                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={async () => {
                    setMealPhotoError(null);
                    const perm =
                      await ImagePicker.requestCameraPermissionsAsync();
                    if (!perm.granted) {
                      setMealPhotoError("Permisiune refuzată pentru cameră.");
                      return;
                    }
                    const result = await ImagePicker.launchCameraAsync({
                      quality: 0.85,
                    });
                    if (result.canceled) return;
                    const uri = result.assets[0]?.uri;
                    if (uri) setMealPhotoUri(uri);
                  }}
                  style={[
                    styles.secondaryButton,
                    { borderColor: tint, flex: 1 },
                  ]}
                >
                  <ThemedText
                    style={[styles.secondaryButtonText, { color: tint }]}
                  >
                    Fă o poză
                  </ThemedText>
                </TouchableOpacity>
              </View>

              {mealPhotoError ? (
                <ThemedText style={styles.aiError}>{mealPhotoError}</ThemedText>
              ) : null}
              {mealAiError ? (
                <ThemedText style={styles.aiError}>{mealAiError}</ThemedText>
              ) : null}

              {mealPhotoUri ? (
                <View style={{ marginTop: 6, gap: 10 }}>
                  <Image
                    source={{ uri: mealPhotoUri }}
                    style={{
                      width: "100%",
                      height: 170,
                      borderRadius: 14,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: "rgba(127,127,127,0.25)",
                    }}
                    contentFit="cover"
                  />
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => setMealPhotoUri(null)}
                    style={[
                      styles.deleteButton,
                      {
                        borderColor: "rgba(127,127,127,0.25)",
                        alignSelf: "flex-start",
                      },
                    ]}
                  >
                    <ThemedText style={{ color: Colors[colorScheme].text }}>
                      Elimină poza
                    </ThemedText>
                  </TouchableOpacity>
                </View>
              ) : null}

              <TouchableOpacity
                accessibilityRole="button"
                disabled={
                  mealAiLoading || (!mealAiText.trim() && !mealPhotoUri)
                }
                onPress={async () => {
                  const allowed = await checkAndConsume("ai_meal");
                  if (!allowed) return;

                  setMealAiLoading(true);
                  setMealAiError(null);
                  try {
                    const description = mealAiText.trim()
                      ? mealAiText.trim()
                      : undefined;
                    const imageBase64 = mealPhotoUri
                      ? await FileSystem.readAsStringAsync(mealPhotoUri, {
                          encoding: "base64",
                        })
                      : undefined;

                    // If both are present, send both; otherwise send whichever exists.
                    const parsed = await mealAIAPI.analyze({
                      imageBase64,
                      description,
                    });

                    const nextName =
                      typeof (parsed as any)?.name === "string"
                        ? (parsed as any).name
                        : "";
                    const nextCarbs = coerceNullableNumber(
                      (parsed as any)?.carbs,
                    );
                    const nextProtein = coerceNullableNumber(
                      (parsed as any)?.protein,
                    );
                    const nextCalories = coerceNullableNumber(
                      (parsed as any)?.calories,
                    );
                    const nextNote =
                      typeof (parsed as any)?.description === "string"
                        ? (parsed as any).description
                        : "";

                    if (nextName) setMealName(nextName);
                    if (nextCarbs != null) setMealCarbsText(String(nextCarbs));
                    if (nextProtein != null)
                      setMealProteinText(String(nextProtein));
                    if (nextCalories != null)
                      setMealCaloriesText(String(nextCalories));
                    if (nextNote)
                      setMealNote((prev) =>
                        prev?.trim()
                          ? `${prev.trim()} · ${nextNote}`
                          : nextNote,
                      );

                    toastSuccess("Interpretat cu AI.");
                  } catch (e: any) {
                    setMealAiError(
                      e?.message || "AI: nu pot completa formularul.",
                    );
                    toastError(e?.message || "AI: nu pot completa formularul.");
                  } finally {
                    setMealAiLoading(false);
                  }
                }}
                style={[
                  styles.aiPrimaryButton,
                  {
                    backgroundColor:
                      colorScheme === "dark" ? "#a855f7" : "#7c3aed",
                    opacity:
                      mealAiLoading || (!mealAiText.trim() && !mealPhotoUri)
                        ? 0.5
                        : 1,
                  },
                ]}
              >
                <ThemedText style={styles.aiPrimaryButtonText}>
                  {mealAiLoading ? "Se interpretează…" : "Interpretează cu AI"}
                </ThemedText>
              </TouchableOpacity>
            </ThemedView>

            <ThemedText style={styles.label}>Nume masă</ThemedText>
            <TextInput
              value={mealName}
              onChangeText={setMealName}
              placeholder="ex: Prânz"
              placeholderTextColor="rgba(127,127,127,0.7)"
              style={[
                styles.input,
                {
                  color: Colors[colorScheme].text,
                  borderColor: "rgba(127,127,127,0.25)",
                },
              ]}
            />

            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <ThemedText style={styles.label}>Carbohidrați (g)</ThemedText>
                <TextInput
                  value={mealCarbsText}
                  onChangeText={setMealCarbsText}
                  keyboardType="decimal-pad"
                  placeholder="ex: 45"
                  placeholderTextColor="rgba(127,127,127,0.7)"
                  style={[
                    styles.input,
                    {
                      color: Colors[colorScheme].text,
                      borderColor: "rgba(127,127,127,0.25)",
                    },
                  ]}
                />
              </View>
              <View style={{ flex: 1 }}>
                <ThemedText style={styles.label}>Proteine (g)</ThemedText>
                <TextInput
                  value={mealProteinText}
                  onChangeText={setMealProteinText}
                  keyboardType="decimal-pad"
                  placeholder="opțional"
                  placeholderTextColor="rgba(127,127,127,0.7)"
                  style={[
                    styles.input,
                    {
                      color: Colors[colorScheme].text,
                      borderColor: "rgba(127,127,127,0.25)",
                    },
                  ]}
                />
              </View>
            </View>

            <ThemedText style={styles.label}>Calorii</ThemedText>
            <TextInput
              value={mealCaloriesText}
              onChangeText={setMealCaloriesText}
              keyboardType="decimal-pad"
              placeholder="opțional"
              placeholderTextColor="rgba(127,127,127,0.7)"
              style={[
                styles.input,
                {
                  color: Colors[colorScheme].text,
                  borderColor: "rgba(127,127,127,0.25)",
                },
              ]}
            />

            <ThemedText style={styles.label}>Notă (opțional)</ThemedText>
            <TextInput
              value={mealNote}
              onChangeText={setMealNote}
              placeholder="ex: poză mai târziu"
              placeholderTextColor="rgba(127,127,127,0.7)"
              style={[
                styles.input,
                {
                  color: Colors[colorScheme].text,
                  borderColor: "rgba(127,127,127,0.25)",
                },
              ]}
            />

            <ThemedText style={styles.label}>Data (opțional)</ThemedText>
            {Platform.OS === "web" || !NativeDateTimePicker ? (
              <TextInput
                value={mealDateText}
                onChangeText={(t) => {
                  setMealDateText(t);
                  if (mealDateTimeError) setMealDateTimeError(null);
                }}
                placeholder="YYYY-MM-DD"
                placeholderTextColor="rgba(127,127,127,0.7)"
                autoCapitalize="none"
                style={[
                  styles.input,
                  {
                    color: Colors[colorScheme].text,
                    borderColor: "rgba(127,127,127,0.25)",
                  },
                ]}
              />
            ) : (
              <>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => {
                    setMealDatePart((prev) => prev ?? new Date());
                    setShowMealDatePicker(true);
                  }}
                  style={[
                    styles.input,
                    {
                      justifyContent: "center",
                      borderColor: "rgba(127,127,127,0.25)",
                    },
                  ]}
                >
                  <ThemedText style={{ color: Colors[colorScheme].text }}>
                    {formatDateInput(mealDatePart ?? new Date())}
                  </ThemedText>
                </TouchableOpacity>
                {showMealDatePicker ? (
                  <View style={{ marginTop: 6 }}>
                    <NativeDateTimePicker
                      value={mealDatePart ?? new Date()}
                      mode="date"
                      display={Platform.OS === "ios" ? "spinner" : "default"}
                      onChange={(event: any, selected?: Date) => {
                        if (Platform.OS === "android") {
                          setShowMealDatePicker(false);
                          if (event?.type === "dismissed") return;
                        }
                        if (selected) setMealDatePart(selected);
                      }}
                    />
                    {Platform.OS === "ios" ? (
                      <TouchableOpacity
                        accessibilityRole="button"
                        onPress={() => setShowMealDatePicker(false)}
                        style={[
                          styles.secondaryButton,
                          { borderColor: tint, marginTop: 8 },
                        ]}
                      >
                        <ThemedText
                          style={[styles.secondaryButtonText, { color: tint }]}
                        >
                          Gata
                        </ThemedText>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : null}
              </>
            )}

            <ThemedText style={styles.label}>Ora (opțional)</ThemedText>
            {Platform.OS === "web" || !NativeDateTimePicker ? (
              <TextInput
                value={mealTimeText}
                onChangeText={(t) => {
                  setMealTimeText(t);
                  if (mealDateTimeError) setMealDateTimeError(null);
                }}
                placeholder="HH:mm"
                placeholderTextColor="rgba(127,127,127,0.7)"
                autoCapitalize="none"
                style={[
                  styles.input,
                  {
                    color: Colors[colorScheme].text,
                    borderColor: "rgba(127,127,127,0.25)",
                  },
                ]}
              />
            ) : (
              <>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => {
                    setMealTimePart((prev) => prev ?? new Date());
                    setShowMealTimePicker(true);
                  }}
                  style={[
                    styles.input,
                    {
                      justifyContent: "center",
                      borderColor: "rgba(127,127,127,0.25)",
                    },
                  ]}
                >
                  <ThemedText style={{ color: Colors[colorScheme].text }}>
                    {formatTimeInput(mealTimePart ?? new Date())}
                  </ThemedText>
                </TouchableOpacity>
                {showMealTimePicker ? (
                  <View style={{ marginTop: 6 }}>
                    <NativeDateTimePicker
                      value={mealTimePart ?? new Date()}
                      mode="time"
                      display={Platform.OS === "ios" ? "spinner" : "default"}
                      onChange={(event: any, selected?: Date) => {
                        if (Platform.OS === "android") {
                          setShowMealTimePicker(false);
                          if (event?.type === "dismissed") return;
                        }
                        if (selected) setMealTimePart(selected);
                      }}
                    />
                    {Platform.OS === "ios" ? (
                      <TouchableOpacity
                        accessibilityRole="button"
                        onPress={() => setShowMealTimePicker(false)}
                        style={[
                          styles.secondaryButton,
                          { borderColor: tint, marginTop: 8 },
                        ]}
                      >
                        <ThemedText
                          style={[styles.secondaryButtonText, { color: tint }]}
                        >
                          Gata
                        </ThemedText>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : null}
              </>
            )}

            {mealDateTimeError ? (
              <ThemedText style={{ color: "#ef4444", fontWeight: "700" }}>
                {mealDateTimeError}
              </ThemedText>
            ) : null}

            <TouchableOpacity
              accessibilityRole="button"
              disabled={!canAddMeal || mealSaving}
              onPress={async () => {
                if (parsedCarbs == null) return;
                const ts =
                  Platform.OS === "web" || !NativeDateTimePicker
                    ? parseDateTimeFromPartsOrNull(mealDateText, mealTimeText)
                    : mergedTimestampOrNullFromParts(
                        mealDatePart,
                        mealTimePart,
                      );
                if (
                  (Platform.OS === "web" || !NativeDateTimePicker) &&
                  ts != null &&
                  Number.isNaN(ts)
                ) {
                  setMealDateTimeError(
                    "Te rog introdu o dată/oră validă (YYYY-MM-DD și HH:mm).",
                  );
                  return;
                }
                setMealDateTimeError(null);

                try {
                  setMealSaving(true);
                  let uploadedPhotoUrl: string | null = null;
                  if (mealPhotoUri) {
                    uploadedPhotoUrl = await storageAPI.uploadHealthPhoto({
                      uri: mealPhotoUri,
                      type: "meals",
                    });
                  }
                  await addMeal({
                    name: mealName,
                    carbsG: parsedCarbs,
                    proteinG: parsedProtein ?? undefined,
                    calories: parsedCalories ?? undefined,
                    note: mealNote,
                    timestamp: ts ?? undefined,
                    photoUrl: uploadedPhotoUrl,
                  });
                  toastSuccess("Masă adăugată.");
                  setMealName("");
                  setMealCarbsText("");
                  setMealProteinText("");
                  setMealCaloriesText("");
                  setMealNote("");
                  setMealDateText("");
                  setMealTimeText("");
                  setMealDatePart(null);
                  setMealTimePart(null);
                  setShowMealDatePicker(false);
                  setShowMealTimePicker(false);
                  setMealPhotoUri(null);
                } catch (e: any) {
                  toastError(e?.message || "Nu s-a putut adăuga masa.");
                } finally {
                  setMealSaving(false);
                }
              }}
              style={[
                styles.primaryButton,
                {
                  backgroundColor: tint,
                  opacity: canAddMeal && !mealSaving ? 1 : 0.5,
                },
              ]}
            >
              <ThemedText style={styles.primaryButtonText}>
                {mealSaving ? "Se salvează…" : "Adaugă"}
              </ThemedText>
            </TouchableOpacity>
          </ThemedView>

          <DetailDrawer
            open={mealDetailOpen}
            title={selectedMeal?.name ?? "Detalii masă"}
            onClose={() => {
              setMealDetailOpen(false);
              setSelectedMealId(null);
            }}
          >
            {selectedMeal ? (
              <View style={{ gap: 12 }}>
                {selectedMeal.photoUrl ? (
                  <Image
                    source={{ uri: selectedMeal.photoUrl }}
                    style={{
                      width: "100%",
                      height: 200,
                      borderRadius: 14,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: "rgba(127,127,127,0.25)",
                    }}
                    contentFit="cover"
                  />
                ) : null}

                <ThemedText style={{ opacity: 0.75 }}>
                  {formatDateTime(selectedMeal.timestamp)}
                </ThemedText>

                <View style={{ gap: 6 }}>
                  <ThemedText type="defaultSemiBold">Rezumat</ThemedText>
                  <ThemedText style={{ opacity: 0.9 }}>
                    Carbohidrați: {selectedMeal.carbsG} g
                  </ThemedText>
                  {selectedMeal.proteinG != null ? (
                    <ThemedText style={{ opacity: 0.9 }}>
                      Proteine: {selectedMeal.proteinG} g
                    </ThemedText>
                  ) : null}
                  {selectedMeal.calories != null ? (
                    <ThemedText style={{ opacity: 0.9 }}>
                      Calorii: {selectedMeal.calories} kcal
                    </ThemedText>
                  ) : null}
                </View>

                {selectedMeal.note?.trim() ? (
                  <View style={{ gap: 6 }}>
                    <ThemedText type="defaultSemiBold">Descriere</ThemedText>
                    <ThemedText style={{ opacity: 0.9 }}>
                      {selectedMeal.note}
                    </ThemedText>
                  </View>
                ) : null}

                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={mealDeletingId === selectedMeal.id}
                  onPress={() => {
                    (async () => {
                      try {
                        setMealDeletingId(selectedMeal.id);
                        await removeMeal(selectedMeal.id);
                        toastSuccess("Masă ștearsă.");
                        setMealDetailOpen(false);
                        setSelectedMealId(null);
                      } catch (e: any) {
                        toastError(e?.message || "Nu s-a putut șterge masa.");
                      } finally {
                        setMealDeletingId((cur) =>
                          cur === selectedMeal.id ? null : cur,
                        );
                      }
                    })();
                  }}
                  style={[
                    styles.primaryButton,
                    {
                      backgroundColor: "#ef4444",
                      opacity: mealDeletingId === selectedMeal.id ? 0.6 : 1,
                    },
                  ]}
                >
                  <ThemedText style={styles.primaryButtonText}>
                    {mealDeletingId === selectedMeal.id
                      ? "Se șterge…"
                      : "Șterge masa"}
                  </ThemedText>
                </TouchableOpacity>
              </View>
            ) : (
              <ThemedText style={{ opacity: 0.8 }}>
                Nu există detalii.
              </ThemedText>
            )}
          </DetailDrawer>

          <ThemedView style={styles.card}>
            <ThemedText type="subtitle">Istoric mese</ThemedText>
            {meals.length === 0 ? (
              <ThemedText style={{ opacity: 0.8 }}>
                Nu există încă mese.
              </ThemedText>
            ) : (
              <View style={{ gap: 10 }}>
                {meals.slice(0, mealsLimit).map((item, idx) => (
                  <View key={item.id} style={{ gap: 10 }}>
                    {idx === 0 ? null : <View style={styles.separator} />}
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setSelectedMealId(item.id);
                        setMealDetailOpen(true);
                      }}
                      style={({ pressed }) => [
                        styles.mealItemCard,
                        {
                          backgroundColor: pressed
                            ? colorScheme === "dark"
                              ? "rgba(127,127,127,0.14)"
                              : "rgba(127,127,127,0.10)"
                            : colorScheme === "dark"
                              ? "rgba(127,127,127,0.10)"
                              : "rgba(127,127,127,0.06)",
                          borderColor: "rgba(127,127,127,0.25)",
                        },
                      ]}
                    >
                      {/* Row 1: title */}
                      <View style={styles.mealRow1}>
                        <ThemedText
                          type="defaultSemiBold"
                          style={{ fontSize: 16, flex: 1 }}
                        >
                          {item.name}
                        </ThemedText>
                        <IconSymbol
                          size={18}
                          name="chevron.right"
                          color="rgba(127,127,127,0.7)"
                        />
                      </View>

                      {/* Row 2: macros */}
                      <View style={styles.mealRow2}>
                        <ThemedText style={{ opacity: 0.85 }}>
                          Carbo: {item.carbsG}g
                          {item.proteinG != null
                            ? ` · Proteine: ${item.proteinG}g`
                            : ""}
                          {item.calories != null
                            ? ` · Calorii: ${item.calories} kcal`
                            : ""}
                        </ThemedText>
                      </View>

                      {/* Row 3: date + image */}
                      <View style={styles.mealRow3}>
                        <ThemedText style={{ opacity: 0.7, flex: 1 }}>
                          {formatDateTime(item.timestamp)}
                        </ThemedText>
                        {item.photoUrl ? (
                          <Image
                            source={{ uri: item.photoUrl }}
                            style={styles.mealThumbSmall}
                            contentFit="cover"
                          />
                        ) : (
                          <View
                            style={[
                              styles.mealThumbSmall,
                              {
                                backgroundColor:
                                  colorScheme === "dark"
                                    ? "rgba(255,255,255,0.06)"
                                    : "rgba(0,0,0,0.04)",
                                alignItems: "center",
                                justifyContent: "center",
                              },
                            ]}
                          >
                            <IconSymbol
                              size={18}
                              name="plus.circle.fill"
                              color="rgba(127,127,127,0.65)"
                            />
                          </View>
                        )}
                      </View>
                    </Pressable>
                  </View>
                ))}

                {mealsLimit < meals.length ? (
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() =>
                      setMealsLimit((n) =>
                        Math.min(meals.length, n + PAGE_SIZE),
                      )
                    }
                    style={[
                      styles.secondaryButton,
                      { borderColor: tint, marginTop: 10 },
                    ]}
                  >
                    <ThemedText
                      style={[styles.secondaryButtonText, { color: tint }]}
                    >
                      Încarcă mai multe ({mealsLimit}/{meals.length})
                    </ThemedText>
                  </TouchableOpacity>
                ) : (
                  <ThemedText style={{ opacity: 0.7, marginTop: 10 }}>
                    Afișate {Math.min(meals.length, mealsLimit)} din{" "}
                    {meals.length}
                  </ThemedText>
                )}
              </View>
            )}
          </ThemedView>
        </>
      ) : null}

      {activeTab === "labs" ? (
        <>
          <ThemedView style={styles.card}>
            <ThemedText type="subtitle">Adaugă rezultat analiză</ThemedText>

            <ThemedText style={styles.label}>Imagini (opțional)</ThemedText>
            <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap" }}>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={async () => {
                  setLabAiError(null);
                  const perm =
                    await ImagePicker.requestMediaLibraryPermissionsAsync();
                  if (!perm.granted) {
                    setLabAiError("Permisiune refuzată pentru galerie.");
                    return;
                  }
                  const result = await ImagePicker.launchImageLibraryAsync({
                    mediaTypes: "images",
                    allowsMultipleSelection: true,
                    quality: 0.8,
                  });
                  if (result.canceled) return;
                  const next = result.assets.map((a) => ({
                    uri: a.uri,
                    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
                  }));
                  setLabImages((prev) => [...prev, ...next]);
                }}
                style={[styles.secondaryButton, { borderColor: tint }]}
              >
                <ThemedText
                  style={[styles.secondaryButtonText, { color: tint }]}
                >
                  Alege din galerie
                </ThemedText>
              </TouchableOpacity>

              <TouchableOpacity
                accessibilityRole="button"
                onPress={async () => {
                  setLabAiError(null);
                  const perm =
                    await ImagePicker.requestCameraPermissionsAsync();
                  if (!perm.granted) {
                    setLabAiError("Permisiune refuzată pentru cameră.");
                    return;
                  }
                  const result = await ImagePicker.launchCameraAsync({
                    quality: 0.85,
                  });
                  if (result.canceled) return;
                  const uri = result.assets[0]?.uri;
                  if (!uri) return;
                  setLabImages((prev) => [
                    ...prev,
                    {
                      uri,
                      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
                    },
                  ]);
                }}
                style={[styles.secondaryButton, { borderColor: tint }]}
              >
                <ThemedText
                  style={[styles.secondaryButtonText, { color: tint }]}
                >
                  Fă o poză
                </ThemedText>
              </TouchableOpacity>

              <TouchableOpacity
                accessibilityRole="button"
                disabled={labAiLoading || labImages.length === 0}
                onPress={async () => {
                  setLabAiLoading(true);
                  setLabAiError(null);
                  try {
                    const all: AIDetectedLabResult[] = [];
                    for (let i = 0; i < labImages.length; i++) {
                      const assetUri = labImages[i].uri;
                      // Re-open picker asset base64 is not stored; re-pick isn't ideal.
                      // For now, read base64 via ImagePicker is not persisted, so we rely on storage read via FileSystem in API layer.
                      // Instead: use the uri file content as base64 by reading it here.
                      const base64 = await FileSystem.readAsStringAsync(
                        assetUri,
                        {
                          encoding: "base64",
                        },
                      );
                      const res = await labAIAPI.analyze({
                        imageBase64: base64,
                      });
                      all.push(...res);
                    }
                    // Deduplicate by test_name (keep longer notes)
                    const unique = all.reduce(
                      (acc: AIDetectedLabResult[], cur) => {
                        const existing = acc.find(
                          (x) =>
                            x.test_name?.toLowerCase?.() ===
                            cur.test_name?.toLowerCase?.(),
                        );
                        if (!existing) {
                          acc.push(cur);
                        } else if (
                          (cur.notes?.length || 0) >
                          (existing.notes?.length || 0)
                        ) {
                          const idx = acc.indexOf(existing);
                          acc[idx] = cur;
                        }
                        return acc;
                      },
                      [],
                    );
                    setLabAiResults(unique);

                    if (unique.length > 0) {
                      const combinedTestName = unique
                        .map((r) => r.test_name)
                        .join(", ");
                      const combinedValue = unique
                        .map((r) => `${r.test_name}: ${r.value}${r.unit || ""}`)
                        .join(" | ");
                      const combinedNotes = unique
                        .map((r) => {
                          const statusEmoji =
                            r.status === "high"
                              ? "🔴"
                              : r.status === "low"
                                ? "🟡"
                                : "🟢";
                          const valueText = `${r.value}${r.unit || ""}`;
                          return `${statusEmoji} ${r.test_name} (${valueText}): ${r.notes || "Fără note suplimentare"}`;
                        })
                        .join("\n\n");

                      setLabTestName(combinedTestName);
                      setLabValue(combinedValue);
                      setLabNotes((prev) =>
                        prev?.trim()
                          ? `${prev.trim()}\n\n${combinedNotes}`
                          : combinedNotes,
                      );
                    }
                  } catch (e: any) {
                    setLabAiError(
                      e?.message || "Nu s-au putut analiza imaginile cu AI.",
                    );
                  } finally {
                    setLabAiLoading(false);
                  }
                }}
                style={[
                  styles.secondaryButton,
                  {
                    borderColor: tint,
                    opacity: labAiLoading || labImages.length === 0 ? 0.5 : 1,
                  },
                ]}
              >
                <ThemedText
                  style={[styles.secondaryButtonText, { color: tint }]}
                >
                  {labAiLoading
                    ? "Se analizează…"
                    : `Analizează cu AI (${labImages.length})`}
                </ThemedText>
              </TouchableOpacity>
            </View>

            {labAiError ? (
              <ThemedText style={{ color: "#ef4444", fontWeight: "700" }}>
                {labAiError}
              </ThemedText>
            ) : null}

            {labImages.length > 0 ? (
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: 10,
                  marginTop: 6,
                }}
              >
                {labImages.map((img) => (
                  <View key={img.id} style={{ width: 92 }}>
                    <Image
                      source={{ uri: img.uri }}
                      style={{
                        width: 92,
                        height: 72,
                        borderRadius: 12,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: "rgba(127,127,127,0.25)",
                      }}
                      contentFit="cover"
                    />
                    <TouchableOpacity
                      accessibilityRole="button"
                      onPress={() =>
                        setLabImages((prev) =>
                          prev.filter((x) => x.id !== img.id),
                        )
                      }
                      style={[
                        styles.deleteButton,
                        { marginTop: 6, alignSelf: "stretch" },
                      ]}
                    >
                      <ThemedText style={{ color: Colors[colorScheme].text }}>
                        Elimină
                      </ThemedText>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            ) : null}

            {labAiResults.length > 0 ? (
              <ThemedView style={[styles.card, { marginTop: 10 }]}>
                <ThemedText type="defaultSemiBold">
                  AI a detectat {labAiResults.length}{" "}
                  {labAiResults.length === 1 ? "rezultat" : "rezultate"}
                </ThemedText>
                {labAiResults.map((r, idx) => {
                  const statusEmoji =
                    r.status === "high"
                      ? "🔴"
                      : r.status === "low"
                        ? "🟡"
                        : "🟢";
                  return (
                    <View key={`${r.test_name}-${idx}`} style={{ gap: 2 }}>
                      <ThemedText type="defaultSemiBold">
                        {statusEmoji} {r.test_name} · {r.value}
                        {r.unit || ""}
                      </ThemedText>
                      {r.notes ? (
                        <ThemedText style={{ opacity: 0.8 }}>
                          {r.notes}
                        </ThemedText>
                      ) : null}
                    </View>
                  );
                })}
              </ThemedView>
            ) : null}
            <ThemedText style={styles.label}>Nume test</ThemedText>
            <TextInput
              value={labTestName}
              onChangeText={setLabTestName}
              placeholder="ex: HbA1c"
              placeholderTextColor="rgba(127,127,127,0.7)"
              style={[
                styles.input,
                {
                  color: Colors[colorScheme].text,
                  borderColor: "rgba(127,127,127,0.25)",
                },
              ]}
            />

            <ThemedText style={styles.label}>Valoare</ThemedText>
            <TextInput
              value={labValue}
              onChangeText={setLabValue}
              placeholder="ex: 6.4 %"
              placeholderTextColor="rgba(127,127,127,0.7)"
              style={[
                styles.input,
                {
                  color: Colors[colorScheme].text,
                  borderColor: "rgba(127,127,127,0.25)",
                },
              ]}
            />

            <ThemedText style={styles.label}>Notițe (opțional)</ThemedText>
            <TextInput
              value={labNotes}
              onChangeText={setLabNotes}
              placeholder="Observații…"
              placeholderTextColor="rgba(127,127,127,0.7)"
              style={[
                styles.input,
                {
                  color: Colors[colorScheme].text,
                  borderColor: "rgba(127,127,127,0.25)",
                },
              ]}
            />

            <TouchableOpacity
              accessibilityRole="button"
              disabled={!canAddLab || labSaving}
              onPress={async () => {
                try {
                  setLabSaving(true);
                  // Upload images if any
                  let uploaded: string[] = [];
                  if (labImages.length > 0) {
                    uploaded = await Promise.all(
                      labImages.map((x) =>
                        storageAPI.uploadHealthPhoto({
                          uri: x.uri,
                          type: "labs",
                        }),
                      ),
                    );
                  }
                  await addLab({
                    testName: labTestName,
                    value: labValue,
                    notes: labNotes,
                    photoUrl: uploaded[0] ?? null,
                    photoUrls: uploaded.length ? uploaded : null,
                  });
                  toastSuccess("Analiză adăugată.");
                } catch (e: any) {
                  toastError(e?.message || "Nu s-a putut salva analiza.");
                  return;
                } finally {
                  setLabSaving(false);
                }
                setLabTestName("");
                setLabValue("");
                setLabNotes("");
                setLabImages([]);
                setLabAiResults([]);
              }}
              style={[
                styles.primaryButton,
                {
                  backgroundColor: tint,
                  opacity: canAddLab && !labSaving ? 1 : 0.5,
                },
              ]}
            >
              <ThemedText style={styles.primaryButtonText}>
                {labSaving ? "Se salvează…" : "Adaugă"}
              </ThemedText>
            </TouchableOpacity>
          </ThemedView>

          <ThemedView style={styles.card}>
            <ThemedText type="subtitle">Istoric analize</ThemedText>
            {labs.length === 0 ? (
              <ThemedText style={{ opacity: 0.8 }}>
                Nu există încă analize.
              </ThemedText>
            ) : (
              <View style={{ gap: 10 }}>
                {labs.slice(0, labsLimit).map((item, idx) => (
                  <View key={item.id} style={{ gap: 10 }}>
                    {idx === 0 ? null : <View style={styles.separator} />}
                    <View style={styles.entryRow}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <ThemedText type="defaultSemiBold">
                          {item.testName} · {item.value}
                        </ThemedText>
                        <ThemedText style={{ opacity: 0.7 }}>
                          {formatDateTime(item.timestamp)}
                        </ThemedText>
                        {item.notes ? (
                          <ThemedText style={{ opacity: 0.85 }}>
                            {item.notes}
                          </ThemedText>
                        ) : null}
                      </View>
                      <TouchableOpacity
                        accessibilityRole="button"
                        disabled={labDeletingId === item.id}
                        onPress={() => {
                          (async () => {
                            try {
                              setLabDeletingId(item.id);
                              await removeLab(item.id);
                              toastSuccess("Analiză ștearsă.");
                            } catch (e: any) {
                              toastError(
                                e?.message || "Nu s-a putut șterge analiza.",
                              );
                            } finally {
                              setLabDeletingId((cur) =>
                                cur === item.id ? null : cur,
                              );
                            }
                          })();
                        }}
                        style={[
                          styles.deleteButton,
                          { borderColor: "rgba(127,127,127,0.25)" },
                        ]}
                      >
                        <ThemedText style={{ color: Colors[colorScheme].text }}>
                          {labDeletingId === item.id ? "Se șterge…" : "Șterge"}
                        </ThemedText>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}

                {labsLimit < labs.length ? (
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() =>
                      setLabsLimit((n) => Math.min(labs.length, n + PAGE_SIZE))
                    }
                    style={[
                      styles.secondaryButton,
                      { borderColor: tint, marginTop: 10 },
                    ]}
                  >
                    <ThemedText
                      style={[styles.secondaryButtonText, { color: tint }]}
                    >
                      Încarcă mai multe ({labsLimit}/{labs.length})
                    </ThemedText>
                  </TouchableOpacity>
                ) : (
                  <ThemedText style={{ opacity: 0.7, marginTop: 10 }}>
                    Afișate {Math.min(labs.length, labsLimit)} din {labs.length}
                  </ThemedText>
                )}
              </View>
            )}
          </ThemedView>
        </>
      ) : null}

      {activeTab === "treatment" ? (
        <>
          <ThemedView style={styles.card}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <ThemedText type="subtitle">Tratament</ThemedText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cum se folosește secțiunea Tratament"
                onPress={() => setTreatmentInfoDrawerOpen(true)}
                style={({ pressed }) => ({
                  paddingVertical: 6,
                  paddingHorizontal: 10,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <ThemedText style={{ color: tint, fontWeight: "600" }}>
                  Info
                </ThemedText>
              </Pressable>
            </View>

            <ThemedText style={[styles.label, { marginTop: 12 }]}>
              Tip
            </ThemedText>
            <View style={styles.pills}>
              {(["insulin", "medication"] as const).map((t) => {
                const active = t === treatmentType;
                return (
                  <TouchableOpacity
                    key={t}
                    accessibilityRole="button"
                    onPress={() => setTreatmentType(t)}
                    style={[
                      styles.pill,
                      {
                        borderColor: tint,
                        backgroundColor: active ? tint : "transparent",
                      },
                    ]}
                  >
                    <ThemedText
                      style={{
                        color: active ? "white" : tint,
                        fontWeight: "700",
                      }}
                    >
                      {t === "insulin" ? "Insulină" : "Medicație"}
                    </ThemedText>
                  </TouchableOpacity>
                );
              })}
            </View>

            {treatmentType === "insulin" ? (
              <>
                <ThemedText style={styles.label}>Tip insulină</ThemedText>
                <View style={styles.pills}>
                  {(["basal", "rapid"] as const).map((t) => {
                    const active = t === insulinType;
                    return (
                      <TouchableOpacity
                        key={t}
                        accessibilityRole="button"
                        onPress={() => setInsulinType(t)}
                        style={[
                          styles.pill,
                          {
                            borderColor: tint,
                            backgroundColor: active ? tint : "transparent",
                          },
                        ]}
                      >
                        <ThemedText
                          style={{
                            color: active ? "white" : tint,
                            fontWeight: "700",
                          }}
                        >
                          {t === "basal" ? "Bazală" : "Rapidă"}
                        </ThemedText>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            ) : (
              <>
                <ThemedText style={styles.label}>Nume medicament</ThemedText>
                <TextInput
                  value={medicationName}
                  onChangeText={setMedicationName}
                  placeholder="ex: Metformin"
                  placeholderTextColor="rgba(127,127,127,0.7)"
                  style={[
                    styles.input,
                    {
                      color: Colors[colorScheme].text,
                      borderColor: "rgba(127,127,127,0.25)",
                    },
                  ]}
                />
              </>
            )}

            <ThemedText style={styles.label}>Doză</ThemedText>
            <TextInput
              value={doseText}
              onChangeText={setDoseText}
              keyboardType="decimal-pad"
              placeholder={
                treatmentType === "insulin" ? "ex: 8 (U)" : "ex: 500 (mg)"
              }
              placeholderTextColor="rgba(127,127,127,0.7)"
              style={[
                styles.input,
                {
                  color: Colors[colorScheme].text,
                  borderColor: "rgba(127,127,127,0.25)",
                },
              ]}
            />

            <ThemedText style={styles.label}>Notițe (opțional)</ThemedText>
            <TextInput
              value={treatmentNotes}
              onChangeText={setTreatmentNotes}
              placeholder="Observații…"
              placeholderTextColor="rgba(127,127,127,0.7)"
              style={[
                styles.input,
                {
                  color: Colors[colorScheme].text,
                  borderColor: "rgba(127,127,127,0.25)",
                },
              ]}
            />

            <ThemedText style={styles.label}>Data (opțional)</ThemedText>
            {Platform.OS === "web" || !NativeDateTimePicker ? (
              <TextInput
                value={treatmentDateText}
                onChangeText={(t) => {
                  setTreatmentDateText(t);
                  if (treatmentDateTimeError) setTreatmentDateTimeError(null);
                }}
                placeholder="YYYY-MM-DD"
                placeholderTextColor="rgba(127,127,127,0.7)"
                autoCapitalize="none"
                style={[
                  styles.input,
                  {
                    color: Colors[colorScheme].text,
                    borderColor: "rgba(127,127,127,0.25)",
                  },
                ]}
              />
            ) : (
              <>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => {
                    setTreatmentDatePart((prev) => prev ?? new Date());
                    setShowTreatmentDatePicker(true);
                  }}
                  style={[
                    styles.input,
                    {
                      justifyContent: "center",
                      borderColor: "rgba(127,127,127,0.25)",
                    },
                  ]}
                >
                  <ThemedText style={{ color: Colors[colorScheme].text }}>
                    {formatDateInput(treatmentDatePart ?? new Date())}
                  </ThemedText>
                </TouchableOpacity>
                {showTreatmentDatePicker ? (
                  <View style={{ marginTop: 6 }}>
                    <NativeDateTimePicker
                      value={treatmentDatePart ?? new Date()}
                      mode="date"
                      display={Platform.OS === "ios" ? "spinner" : "default"}
                      onChange={(event: any, selected?: Date) => {
                        if (Platform.OS === "android") {
                          setShowTreatmentDatePicker(false);
                          if (event?.type === "dismissed") return;
                        }
                        if (selected) setTreatmentDatePart(selected);
                      }}
                    />
                    {Platform.OS === "ios" ? (
                      <TouchableOpacity
                        accessibilityRole="button"
                        onPress={() => setShowTreatmentDatePicker(false)}
                        style={[
                          styles.secondaryButton,
                          { borderColor: tint, marginTop: 8 },
                        ]}
                      >
                        <ThemedText
                          style={[styles.secondaryButtonText, { color: tint }]}
                        >
                          Gata
                        </ThemedText>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : null}
              </>
            )}

            <ThemedText style={styles.label}>Ora (opțional)</ThemedText>
            {Platform.OS === "web" || !NativeDateTimePicker ? (
              <TextInput
                value={treatmentTimeText}
                onChangeText={(t) => {
                  setTreatmentTimeText(t);
                  if (treatmentDateTimeError) setTreatmentDateTimeError(null);
                }}
                placeholder="HH:mm"
                placeholderTextColor="rgba(127,127,127,0.7)"
                autoCapitalize="none"
                style={[
                  styles.input,
                  {
                    color: Colors[colorScheme].text,
                    borderColor: "rgba(127,127,127,0.25)",
                  },
                ]}
              />
            ) : (
              <>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => {
                    setTreatmentTimePart((prev) => prev ?? new Date());
                    setShowTreatmentTimePicker(true);
                  }}
                  style={[
                    styles.input,
                    {
                      justifyContent: "center",
                      borderColor: "rgba(127,127,127,0.25)",
                    },
                  ]}
                >
                  <ThemedText style={{ color: Colors[colorScheme].text }}>
                    {formatTimeInput(treatmentTimePart ?? new Date())}
                  </ThemedText>
                </TouchableOpacity>
                {showTreatmentTimePicker ? (
                  <View style={{ marginTop: 6 }}>
                    <NativeDateTimePicker
                      value={treatmentTimePart ?? new Date()}
                      mode="time"
                      display={Platform.OS === "ios" ? "spinner" : "default"}
                      onChange={(event: any, selected?: Date) => {
                        if (Platform.OS === "android") {
                          setShowTreatmentTimePicker(false);
                          if (event?.type === "dismissed") return;
                        }
                        if (selected) setTreatmentTimePart(selected);
                      }}
                    />
                    {Platform.OS === "ios" ? (
                      <TouchableOpacity
                        accessibilityRole="button"
                        onPress={() => setShowTreatmentTimePicker(false)}
                        style={[
                          styles.secondaryButton,
                          { borderColor: tint, marginTop: 8 },
                        ]}
                      >
                        <ThemedText
                          style={[styles.secondaryButtonText, { color: tint }]}
                        >
                          Gata
                        </ThemedText>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : null}
              </>
            )}

            {treatmentDateTimeError ? (
              <ThemedText style={{ color: "#ef4444", fontWeight: "700" }}>
                {treatmentDateTimeError}
              </ThemedText>
            ) : null}

            <TouchableOpacity
              accessibilityRole="button"
              disabled={!canAddTreatment || treatmentSaving}
              onPress={() => {
                (async () => {
                  if (!parsedDose) return;
                  const ts =
                    Platform.OS === "web" || !NativeDateTimePicker
                      ? parseDateTimeFromPartsOrNull(
                          treatmentDateText,
                          treatmentTimeText,
                        )
                      : mergedTimestampOrNullFromParts(
                          treatmentDatePart,
                          treatmentTimePart,
                        );
                  if (
                    (Platform.OS === "web" || !NativeDateTimePicker) &&
                    ts != null &&
                    Number.isNaN(ts)
                  ) {
                    setTreatmentDateTimeError(
                      "Te rog introdu o dată/oră validă (YYYY-MM-DD și HH:mm).",
                    );
                    return;
                  }
                  setTreatmentDateTimeError(null);
                  try {
                    setTreatmentSaving(true);
                    await addTreatment({
                      treatmentType,
                      insulinType:
                        treatmentType === "insulin" ? insulinType : undefined,
                      medicationName:
                        treatmentType === "medication"
                          ? medicationName
                          : undefined,
                      dose: parsedDose,
                      doseUnit: treatmentType === "insulin" ? "U" : "mg",
                      notes: treatmentNotes,
                      timestamp: ts ?? undefined,
                    });
                    toastSuccess("Tratament adăugat.");
                    setMedicationName("");
                    setDoseText("");
                    setTreatmentNotes("");
                    setTreatmentDateText("");
                    setTreatmentTimeText("");
                    setTreatmentDatePart(null);
                    setTreatmentTimePart(null);
                    setShowTreatmentDatePicker(false);
                    setShowTreatmentTimePicker(false);
                  } catch (e: any) {
                    toastError(
                      e?.message || "Nu s-a putut adăuga tratamentul.",
                    );
                  } finally {
                    setTreatmentSaving(false);
                  }
                })();
              }}
              style={[
                styles.primaryButton,
                {
                  backgroundColor: tint,
                  opacity: canAddTreatment && !treatmentSaving ? 1 : 0.5,
                },
              ]}
            >
              <ThemedText style={styles.primaryButtonText}>
                {treatmentSaving ? "Se salvează…" : "Adaugă"}
              </ThemedText>
            </TouchableOpacity>
          </ThemedView>

          <ThemedView style={styles.card}>
            <ThemedText type="subtitle">Istoric tratament</ThemedText>
            {treatments.length === 0 ? (
              <ThemedText style={{ opacity: 0.8 }}>
                Nu există încă tratamente.
              </ThemedText>
            ) : (
              <View style={{ gap: 10 }}>
                {treatments.slice(0, treatmentsLimit).map((item, idx) => (
                  <View key={item.id} style={{ gap: 10 }}>
                    {idx === 0 ? null : <View style={styles.separator} />}
                    <View style={styles.entryRow}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <ThemedText type="defaultSemiBold">
                          {item.treatmentType === "insulin"
                            ? `${item.insulinType === "basal" ? "Insulină bazală" : "Insulină rapidă"} · ${item.dose}${item.doseUnit}`
                            : `${item.medicationName ?? "Medicație"} · ${item.dose}${item.doseUnit}`}
                        </ThemedText>
                        <ThemedText style={{ opacity: 0.7 }}>
                          {formatDateTime(item.timestamp)}
                        </ThemedText>
                        {item.notes ? (
                          <ThemedText style={{ opacity: 0.85 }}>
                            {item.notes}
                          </ThemedText>
                        ) : null}
                      </View>
                      <TouchableOpacity
                        accessibilityRole="button"
                        disabled={treatmentDeletingId === item.id}
                        onPress={() => {
                          (async () => {
                            try {
                              setTreatmentDeletingId(item.id);
                              await removeTreatment(item.id);
                              toastSuccess("Tratament șters.");
                            } catch (e: any) {
                              toastError(
                                e?.message ||
                                  "Nu s-a putut șterge tratamentul.",
                              );
                            } finally {
                              setTreatmentDeletingId((cur) =>
                                cur === item.id ? null : cur,
                              );
                            }
                          })();
                        }}
                        style={[
                          styles.deleteButton,
                          { borderColor: "rgba(127,127,127,0.25)" },
                        ]}
                      >
                        <ThemedText style={{ color: Colors[colorScheme].text }}>
                          {treatmentDeletingId === item.id
                            ? "Se șterge…"
                            : "Șterge"}
                        </ThemedText>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}

                {treatmentsLimit < treatments.length ? (
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() =>
                      setTreatmentsLimit((n) =>
                        Math.min(treatments.length, n + PAGE_SIZE),
                      )
                    }
                    style={[
                      styles.secondaryButton,
                      { borderColor: tint, marginTop: 10 },
                    ]}
                  >
                    <ThemedText
                      style={[styles.secondaryButtonText, { color: tint }]}
                    >
                      Încarcă mai multe ({treatmentsLimit}/{treatments.length})
                    </ThemedText>
                  </TouchableOpacity>
                ) : (
                  <ThemedText style={{ opacity: 0.7, marginTop: 10 }}>
                    Afișate {Math.min(treatments.length, treatmentsLimit)} din{" "}
                    {treatments.length}
                  </ThemedText>
                )}
              </View>
            )}
          </ThemedView>
        </>
      ) : null}

      {activeTab === "plan" ? (
        <>
          <ThemedView style={styles.card}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <ThemedText type="subtitle">Plan de tratament</ThemedText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cum se folosește planul de tratament"
                onPress={() => setPlanInfoDrawerOpen(true)}
                style={({ pressed }) => ({
                  paddingVertical: 6,
                  paddingHorizontal: 10,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <ThemedText style={{ color: tint, fontWeight: "600" }}>
                  Info
                </ThemedText>
              </Pressable>
            </View>
            <View
              style={{
                flexDirection: "row",
                gap: 10,
                marginTop: 12,
                marginBottom: 4,
                flexWrap: "wrap",
              }}
            >
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setPlanItemAddOpen(true)}
                style={[styles.primaryButton, { backgroundColor: tint }]}
                activeOpacity={0.8}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <IconSymbol
                    size={20}
                    name="plus.circle.fill"
                    color="white"
                  />
                  <ThemedText style={styles.primaryButtonText}>
                    Adaugă element în plan
                  </ThemedText>
                </View>
              </TouchableOpacity>
            </View>
            {!activePlan ? (
              <ThemedText style={{ opacity: 0.8, marginTop: 12 }}>
                Nu există plan activ.
              </ThemedText>
            ) : planItems.length === 0 ? (
              <ThemedText style={{ opacity: 0.8, marginTop: 12 }}>
                Nu există elemente. Adaugă unul cu butonul de mai sus.
              </ThemedText>
            ) : (
              <View style={{ gap: 10, marginTop: 4 }}>
                {planItems.slice(0, planItemsLimit).map((item, idx) => (
                  <View key={item.id} style={{ gap: 10 }}>
                    {idx === 0 ? null : <View style={styles.separator} />}
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setSelectedPlanItemId(item.id);
                        setPlanItemDetailOpen(true);
                      }}
                      style={({ pressed }) => [
                        {
                          paddingVertical: 12,
                          paddingHorizontal: 12,
                          borderRadius: 12,
                          borderWidth: StyleSheet.hairlineWidth,
                          borderColor: "rgba(127,127,127,0.25)",
                          backgroundColor: pressed
                            ? colorScheme === "dark"
                              ? "rgba(127,127,127,0.14)"
                              : "rgba(127,127,127,0.10)"
                            : colorScheme === "dark"
                              ? "rgba(127,127,127,0.10)"
                              : "rgba(127,127,127,0.06)",
                          overflow: "hidden",
                        },
                      ]}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 10,
                        }}
                      >
                        <View
                          style={{
                            flex: 1,
                            gap: 4,
                            minWidth: 0,
                          }}
                        >
                          <ThemedText
                            type="defaultSemiBold"
                            numberOfLines={2}
                            ellipsizeMode="tail"
                          >
                            {item.name} · {item.dosage}
                            {item.timeOfDay ? ` · ${item.timeOfDay}` : ""}
                          </ThemedText>
                          {item.timeOfDay ? null : (
                            <ThemedText
                              style={{ opacity: 0.75 }}
                              numberOfLines={1}
                              ellipsizeMode="tail"
                            >
                              {item.frequency}
                            </ThemedText>
                          )}
                        </View>
                        <View style={{ paddingLeft: 4 }}>
                          <IconSymbol
                            size={18}
                            name="chevron.right"
                            color="rgba(127,127,127,0.7)"
                          />
                        </View>
                      </View>
                    </Pressable>
                  </View>
                ))}

                {planItemsLimit < planItems.length ? (
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() =>
                      setPlanItemsLimit((n) =>
                        Math.min(planItems.length, n + PAGE_SIZE),
                      )
                    }
                    style={[
                      styles.secondaryButton,
                      { borderColor: tint, marginTop: 10 },
                    ]}
                  >
                    <ThemedText
                      style={[styles.secondaryButtonText, { color: tint }]}
                    >
                      Încarcă mai multe ({planItemsLimit}/{planItems.length})
                    </ThemedText>
                  </TouchableOpacity>
                ) : (
                  <ThemedText style={{ opacity: 0.7, marginTop: 10 }}>
                    Afișate {Math.min(planItems.length, planItemsLimit)} din{" "}
                    {planItems.length}
                  </ThemedText>
                )}
              </View>
            )}

            {planItemHistory.length > 0 && (
              <View style={{ marginTop: 24, gap: 10 }}>
                <ThemedText type="defaultSemiBold" style={{ marginBottom: 4 }}>
                  Istoric plan
                </ThemedText>
                <ThemedText style={{ opacity: 0.8, marginBottom: 8 }}>
                  Elemente șterse din plan (doar vizualizare)
                </ThemedText>
                {planItemHistory.map((item) => (
                  <View
                    key={item.id}
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: "rgba(127,127,127,0.25)",
                      backgroundColor: "rgba(127,127,127,0.06)",
                      gap: 4,
                    }}
                  >
                    <ThemedText type="defaultSemiBold" numberOfLines={2}>
                      {item.name}
                      {item.dosage?.trim() ? ` · ${item.dosage}` : ""}
                    </ThemedText>
                    {item.timeOfDay?.trim() ? (
                      <ThemedText style={{ opacity: 0.85 }} numberOfLines={1}>
                        {item.timeOfDay}
                      </ThemedText>
                    ) : null}
                    <ThemedText
                      style={{ opacity: 0.65, fontSize: 13, marginTop: 4 }}
                    >
                      Șters la {formatDateTime(item.deletedAt)}
                    </ThemedText>
                  </View>
                ))}
              </View>
            )}
          </ThemedView>
        </>
      ) : null}

      {/* Drawere plan – montate mereu */}
      <DetailDrawer
        open={planItemDetailOpen}
        title={planItemEditing ? "Editează tratament" : "Detalii tratament"}
        onClose={() => {
          setPlanItemDetailOpen(false);
          setSelectedPlanItemId(null);
          setPlanItemEditing(false);
          setShowPlanItemEditTimePicker(false);
        }}
      >
        {selectedPlanItem ? (
          <View style={{ gap: 12 }}>
            {!planItemEditing ? (
              <>
                {activePlan?.title ? (
                  <View style={{ gap: 6 }}>
                    <ThemedText type="defaultSemiBold">Plan</ThemedText>
                    <ThemedText style={{ opacity: 0.9 }}>
                      {activePlan.title}
                    </ThemedText>
                  </View>
                ) : null}

                <View style={{ gap: 6 }}>
                  <ThemedText type="defaultSemiBold">Nume</ThemedText>
                  <ThemedText style={{ opacity: 0.9 }}>
                    {selectedPlanItem.name}
                  </ThemedText>
                </View>

                <View style={{ gap: 6 }}>
                  <ThemedText type="defaultSemiBold">Tip</ThemedText>
                  <ThemedText style={{ opacity: 0.9 }}>
                    {selectedPlanItem.type === "insulin"
                      ? "Insulină"
                      : selectedPlanItem.type === "medication"
                        ? "Medicație"
                        : "Altul"}
                  </ThemedText>
                </View>

                {selectedPlanItem.dosage?.trim() ? (
                  <View style={{ gap: 6 }}>
                    <ThemedText type="defaultSemiBold">Dozaj</ThemedText>
                    <ThemedText style={{ opacity: 0.9 }}>
                      {selectedPlanItem.dosage}
                    </ThemedText>
                  </View>
                ) : null}

                {selectedPlanItem.timeOfDay?.trim() ? (
                  <View style={{ gap: 6 }}>
                    <ThemedText type="defaultSemiBold">
                      Ora (notificări)
                    </ThemedText>
                    <ThemedText style={{ opacity: 0.9 }}>
                      {selectedPlanItem.timeOfDay}
                    </ThemedText>
                  </View>
                ) : null}

                {selectedPlanItem.frequency?.trim() ? (
                  <View style={{ gap: 6 }}>
                    <ThemedText type="defaultSemiBold">Frecvență</ThemedText>
                    <ThemedText style={{ opacity: 0.9 }}>
                      {selectedPlanItem.frequency}
                    </ThemedText>
                  </View>
                ) : null}

                {selectedPlanItem.instructions?.trim() ? (
                  <View style={{ gap: 6 }}>
                    <ThemedText type="defaultSemiBold">Instrucțiuni</ThemedText>
                    <ThemedText style={{ opacity: 0.9 }}>
                      {selectedPlanItem.instructions}
                    </ThemedText>
                  </View>
                ) : null}

                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => {
                    setPlanItemEditName(selectedPlanItem.name);
                    setPlanItemEditType(selectedPlanItem.type);
                    setPlanItemEditDosage(selectedPlanItem.dosage ?? "");
                    const timesArr = parseTimeOfDayToArray(
                      selectedPlanItem.timeOfDay ?? "",
                    );
                    const n = Math.min(6, Math.max(1, timesArr.length));
                    setPlanItemEditFrequencyNum(n);
                    setPlanItemEditTimes(timesArr.slice(0, n));
                    setPlanItemEditInstructions(
                      selectedPlanItem.instructions ?? "",
                    );
                    setPlanItemEditTimePickerIndex(null);
                    setPlanItemEditing(true);
                  }}
                  style={[
                    styles.secondaryButton,
                    { borderColor: tint, marginTop: 8 },
                  ]}
                >
                  <ThemedText
                    style={[styles.secondaryButtonText, { color: tint }]}
                  >
                    Editează
                  </ThemedText>
                </TouchableOpacity>

                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => {
                    Alert.alert(
                      "Șterge element",
                      `Vrei să ștergi „${selectedPlanItem.name}” din plan? Poți vedea elementele șterse în Istoric plan.`,
                      [
                        { text: "Anulare", style: "cancel" },
                        {
                          text: "Șterge",
                          style: "destructive",
                          onPress: async () => {
                            try {
                              await deletePlanItem(selectedPlanItem.id);
                              setPlanItemDetailOpen(false);
                              setSelectedPlanItemId(null);
                              setPlanItemEditing(false);
                              toastSuccess("Element șters din plan.");
                            } catch (e) {
                              const msg = (e as Error)?.message ?? "";
                              const isRls =
                                /row-level security|permission denied|policy/i.test(
                                  msg,
                                );
                              toastError(
                                isRls
                                  ? "Permisiuni insuficiente. Rulează scriptul din supabase/rls-treatment-items-patient.sql în Supabase (SQL Editor)."
                                  : msg || "Nu s-a putut șterge.",
                              );
                            }
                          },
                        },
                      ],
                    );
                  }}
                  style={[
                    styles.secondaryButton,
                    {
                      borderColor: "#b91c1c",
                      marginTop: 8,
                    },
                  ]}
                >
                  <ThemedText
                    style={[styles.secondaryButtonText, { color: "#b91c1c" }]}
                  >
                    Șterge din plan
                  </ThemedText>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <ThemedText style={styles.label}>Nume</ThemedText>
                <TextInput
                  value={planItemEditName}
                  onChangeText={setPlanItemEditName}
                  placeholder="ex: Metformin"
                  placeholderTextColor="rgba(127,127,127,0.7)"
                  style={[
                    styles.input,
                    {
                      color: Colors[colorScheme].text,
                      borderColor: "rgba(127,127,127,0.25)",
                    },
                  ]}
                />

                <ThemedText style={styles.label}>Tip</ThemedText>
                <View style={styles.pills}>
                  {(["insulin", "medication", "other"] as const).map((t) => {
                    const active = t === planItemEditType;
                    return (
                      <TouchableOpacity
                        key={t}
                        accessibilityRole="button"
                        onPress={() => setPlanItemEditType(t)}
                        style={[
                          styles.pill,
                          {
                            borderColor: tint,
                            backgroundColor: active ? tint : "transparent",
                          },
                        ]}
                      >
                        <ThemedText
                          style={{
                            color: active ? "white" : tint,
                            fontWeight: "700",
                          }}
                        >
                          {t === "insulin"
                            ? "Insulină"
                            : t === "medication"
                              ? "Medicație"
                              : "Altul"}
                        </ThemedText>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <ThemedText style={styles.label}>Dozaj</ThemedText>
                <TextInput
                  value={planItemEditDosage}
                  onChangeText={setPlanItemEditDosage}
                  placeholder="ex: 500 mg sau 8 U"
                  placeholderTextColor="rgba(127,127,127,0.7)"
                  style={[
                    styles.input,
                    {
                      color: Colors[colorScheme].text,
                      borderColor: "rgba(127,127,127,0.25)",
                    },
                  ]}
                />

                <ThemedText style={styles.label}>
                  Câte notificări pe zi?
                </ThemedText>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                  }}
                >
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel="Micșorează numărul de notificări"
                    onPress={() => {
                      const n = Math.max(1, planItemEditFrequencyNum - 1);
                      setPlanItemEditFrequencyNum(n);
                      setPlanItemEditTimes((prev) =>
                        prev.length > n ? prev.slice(0, n) : prev,
                      );
                    }}
                    disabled={planItemEditFrequencyNum <= 1}
                    style={[
                      styles.input,
                      {
                        flex: 0,
                        minWidth: 48,
                        alignItems: "center",
                        justifyContent: "center",
                        borderColor: "rgba(127,127,127,0.25)",
                        opacity: planItemEditFrequencyNum <= 1 ? 0.5 : 1,
                      },
                    ]}
                  >
                    <ThemedText
                      style={{ fontSize: 20, fontWeight: "600", color: tint }}
                    >
                      −
                    </ThemedText>
                  </TouchableOpacity>
                  <View
                    style={[
                      styles.input,
                      {
                        flex: 1,
                        alignItems: "center",
                        justifyContent: "center",
                        borderColor: "rgba(127,127,127,0.25)",
                      },
                    ]}
                  >
                    <ThemedText
                      style={{
                        fontSize: 18,
                        fontWeight: "600",
                        color: Colors[colorScheme].text,
                      }}
                    >
                      {planItemEditFrequencyNum}
                    </ThemedText>
                  </View>
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel="Mărește numărul de notificări"
                    onPress={() => {
                      const n = Math.min(6, planItemEditFrequencyNum + 1);
                      setPlanItemEditFrequencyNum(n);
                      setPlanItemEditTimes((prev) => {
                        if (prev.length >= n) return prev;
                        return [
                          ...prev,
                          ...DEFAULT_TIMES.slice(prev.length, n),
                        ];
                      });
                    }}
                    disabled={planItemEditFrequencyNum >= 6}
                    style={[
                      styles.input,
                      {
                        flex: 0,
                        minWidth: 48,
                        alignItems: "center",
                        justifyContent: "center",
                        borderColor: "rgba(127,127,127,0.25)",
                        opacity: planItemEditFrequencyNum >= 6 ? 0.5 : 1,
                      },
                    ]}
                  >
                    <ThemedText
                      style={{ fontSize: 20, fontWeight: "600", color: tint }}
                    >
                      +
                    </ThemedText>
                  </TouchableOpacity>
                </View>

                {planItemEditFrequencyNum > 0 && (
                  <>
                    <ThemedText style={styles.label}>Ore notificări</ThemedText>
                    {Array.from({
                      length: planItemEditFrequencyNum,
                    }).map((_, i) => (
                      <View
                        key={i}
                        style={{
                          marginBottom:
                            i < planItemEditFrequencyNum - 1 ? 8 : 0,
                        }}
                      >
                        <ThemedText
                          style={[
                            styles.label,
                            { opacity: 0.9, marginBottom: 4 },
                          ]}
                        >
                          Ora {i + 1}
                        </ThemedText>
                        {Platform.OS === "web" || !NativeDateTimePicker ? (
                          <TextInput
                            value={planItemEditTimes[i] ?? ""}
                            onChangeText={(val) => {
                              setPlanItemEditTimes((prev) => {
                                const next = [...prev];
                                next[i] = val;
                                return next;
                              });
                            }}
                            placeholder="HH:mm"
                            placeholderTextColor="rgba(127,127,127,0.7)"
                            style={[
                              styles.input,
                              {
                                color: Colors[colorScheme].text,
                                borderColor: "rgba(127,127,127,0.25)",
                              },
                            ]}
                          />
                        ) : (
                          <>
                            <TouchableOpacity
                              accessibilityRole="button"
                              onPress={() => {
                                setPlanItemEditTimePart(
                                  parseTimeToDate(
                                    planItemEditTimes[i] ?? "08:00",
                                  ),
                                );
                                setPlanItemEditTimePickerIndex(i);
                                setShowPlanItemEditTimePicker(true);
                              }}
                              style={[
                                styles.input,
                                {
                                  justifyContent: "center",
                                  borderColor: "rgba(127,127,127,0.25)",
                                  backgroundColor: "transparent",
                                },
                              ]}
                            >
                              <ThemedText
                                style={{
                                  color: Colors[colorScheme].text,
                                }}
                              >
                                {planItemEditTimes[i]?.trim()
                                  ? planItemEditTimes[i]
                                  : "Alege ora"}
                              </ThemedText>
                            </TouchableOpacity>
                            {showPlanItemEditTimePicker &&
                              planItemEditTimePickerIndex === i &&
                              planItemEditTimePart && (
                                <View style={{ marginTop: 6 }}>
                                  <NativeDateTimePicker
                                    value={planItemEditTimePart}
                                    mode="time"
                                    display={
                                      Platform.OS === "ios"
                                        ? "spinner"
                                        : "default"
                                    }
                                    onChange={(
                                      _event: unknown,
                                      selected?: Date,
                                    ) => {
                                      if (Platform.OS === "android") {
                                        setShowPlanItemEditTimePicker(false);
                                        setPlanItemEditTimePickerIndex(null);
                                      }
                                      if (selected) {
                                        setPlanItemEditTimePart(selected);
                                        setPlanItemEditTimes((prev) => {
                                          const next = [...prev];
                                          next[i] = formatTimeInput(selected);
                                          return next;
                                        });
                                      }
                                    }}
                                  />
                                  {Platform.OS === "ios" && (
                                    <TouchableOpacity
                                      accessibilityRole="button"
                                      onPress={() => {
                                        setShowPlanItemEditTimePicker(false);
                                        setPlanItemEditTimePickerIndex(null);
                                      }}
                                      style={[
                                        styles.secondaryButton,
                                        { borderColor: tint, marginTop: 8 },
                                      ]}
                                    >
                                      <ThemedText
                                        style={[
                                          styles.secondaryButtonText,
                                          { color: tint },
                                        ]}
                                      >
                                        OK
                                      </ThemedText>
                                    </TouchableOpacity>
                                  )}
                                </View>
                              )}
                          </>
                        )}
                      </View>
                    ))}
                  </>
                )}

                <ThemedText style={styles.label}>
                  Instrucțiuni (opțional)
                </ThemedText>
                <TextInput
                  value={planItemEditInstructions}
                  onChangeText={setPlanItemEditInstructions}
                  placeholder="ex: la masă"
                  placeholderTextColor="rgba(127,127,127,0.7)"
                  multiline
                  style={[
                    styles.input,
                    {
                      color: Colors[colorScheme].text,
                      borderColor: "rgba(127,127,127,0.25)",
                      minHeight: 60,
                    },
                  ]}
                />

                <View
                  style={{
                    flexDirection: "row",
                    gap: 10,
                    marginTop: 8,
                  }}
                >
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => setPlanItemEditing(false)}
                    style={[
                      styles.secondaryButton,
                      { flex: 1, borderColor: tint },
                    ]}
                  >
                    <ThemedText
                      style={[styles.secondaryButtonText, { color: tint }]}
                    >
                      Anulare
                    </ThemedText>
                  </TouchableOpacity>
                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={planItemSaving || !planItemEditName.trim()}
                    onPress={async () => {
                      setPlanItemSaving(true);
                      try {
                        await updatePlanItem(selectedPlanItem.id, {
                          name: planItemEditName.trim(),
                          type: planItemEditType,
                          dosage: planItemEditDosage.trim(),
                          timeOfDay: planItemEditTimes
                            .slice(0, planItemEditFrequencyNum)
                            .filter(Boolean)
                            .join(", "),
                          frequency: `${planItemEditFrequencyNum}x/zi`,
                          instructions: planItemEditInstructions.trim(),
                        });
                        toastSuccess(
                          "Tratament actualizat. Notificările vor veni la orele setate.",
                        );
                        setPlanItemEditing(false);
                      } catch (e) {
                        const msg = (e as Error)?.message ?? "";
                        const isRls =
                          /row-level security|permission denied|policy/i.test(
                            msg,
                          );
                        toastError(
                          isRls
                            ? "Permisiuni insuficiente. Rulează scriptul din supabase/rls-treatment-items-patient.sql în Supabase (SQL Editor)."
                            : msg ||
                                "Nu s-a putut actualiza. Verifică conexiunea.",
                        );
                      } finally {
                        setPlanItemSaving(false);
                      }
                    }}
                    style={[
                      styles.primaryButton,
                      {
                        flex: 1,
                        opacity:
                          planItemSaving || !planItemEditName.trim() ? 0.6 : 1,
                      },
                    ]}
                  >
                    <ThemedText style={styles.primaryButtonText}>
                      {planItemSaving ? "Se salvează…" : "Salvează"}
                    </ThemedText>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        ) : (
          <ThemedText style={{ opacity: 0.8 }}>Nu există detalii.</ThemedText>
        )}
      </DetailDrawer>

      <DetailDrawer
        open={planItemAddOpen}
        title="Adaugă element în plan"
        onClose={() => {
          setPlanItemAddOpen(false);
          setPlanItemAddName("");
          setPlanItemAddType("medication");
          setPlanItemAddDosage("");
          setPlanItemAddFrequencyNum(1);
          setPlanItemAddTimes(["08:00"]);
          setPlanItemAddInstructions("");
          setShowPlanItemAddTimePicker(false);
          setPlanItemAddTimePart(null);
          setPlanItemAddFrequencyNum(1);
          setPlanItemAddTimes(["08:00"]);
          setPlanItemAddTimePickerIndex(null);
        }}
      >
        <View style={{ gap: 12 }}>
          {!activePlan ? (
            <View
              style={{
                borderRadius: 12,
                borderWidth: 1,
                borderColor: "rgba(249,115,22,0.25)",
                backgroundColor:
                  colorScheme === "dark"
                    ? "rgba(249,115,22,0.10)"
                    : "rgba(249,115,22,0.08)",
                padding: 12,
              }}
            >
              <ThemedText type="defaultSemiBold" style={{ marginBottom: 4 }}>
                Nu există plan activ
              </ThemedText>
              <ThemedText style={{ opacity: 0.85 }}>
                Poți completa detaliile elementului, dar salvarea este disponibilă
                doar după ce primești sau activezi un plan de tratament.
              </ThemedText>
            </View>
          ) : null}
          <ThemedText style={styles.label}>Nume</ThemedText>
          <TextInput
            value={planItemAddName}
            onChangeText={setPlanItemAddName}
            placeholder="ex: Metformin, Insulină bazală"
            placeholderTextColor="rgba(127,127,127,0.7)"
            style={[
              styles.input,
              {
                color: Colors[colorScheme].text,
                borderColor: "rgba(127,127,127,0.25)",
              },
            ]}
          />

          <ThemedText style={styles.label}>Tip</ThemedText>
          <View style={styles.pills}>
            {(["insulin", "medication", "other"] as const).map((t) => {
              const active = t === planItemAddType;
              return (
                <TouchableOpacity
                  key={t}
                  accessibilityRole="button"
                  onPress={() => setPlanItemAddType(t)}
                  style={[
                    styles.pill,
                    {
                      borderColor: tint,
                      backgroundColor: active ? tint : "transparent",
                    },
                  ]}
                >
                  <ThemedText
                    style={{
                      color: active ? "white" : tint,
                      fontWeight: "700",
                    }}
                  >
                    {t === "insulin"
                      ? "Insulină"
                      : t === "medication"
                        ? "Medicație"
                        : "Altul"}
                  </ThemedText>
                </TouchableOpacity>
              );
            })}
          </View>

          <ThemedText style={styles.label}>Dozaj</ThemedText>
          <TextInput
            value={planItemAddDosage}
            onChangeText={setPlanItemAddDosage}
            placeholder="ex: 500 mg sau 8 U"
            placeholderTextColor="rgba(127,127,127,0.7)"
            style={[
              styles.input,
              {
                color: Colors[colorScheme].text,
                borderColor: "rgba(127,127,127,0.25)",
              },
            ]}
          />

          <ThemedText style={styles.label}>Câte notificări pe zi?</ThemedText>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
            }}
          >
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Micșorează numărul de notificări"
              onPress={() => {
                const n = Math.max(1, planItemAddFrequencyNum - 1);
                setPlanItemAddFrequencyNum(n);
                setPlanItemAddTimes((prev) =>
                  prev.length > n ? prev.slice(0, n) : prev,
                );
              }}
              disabled={planItemAddFrequencyNum <= 1}
              style={[
                styles.input,
                {
                  flex: 0,
                  minWidth: 48,
                  alignItems: "center",
                  justifyContent: "center",
                  borderColor: "rgba(127,127,127,0.25)",
                  opacity: planItemAddFrequencyNum <= 1 ? 0.5 : 1,
                },
              ]}
            >
              <ThemedText
                style={{ fontSize: 20, fontWeight: "600", color: tint }}
              >
                −
              </ThemedText>
            </TouchableOpacity>
            <View
              style={[
                styles.input,
                {
                  flex: 1,
                  alignItems: "center",
                  justifyContent: "center",
                  borderColor: "rgba(127,127,127,0.25)",
                },
              ]}
            >
              <ThemedText
                style={{
                  fontSize: 18,
                  fontWeight: "600",
                  color: Colors[colorScheme].text,
                }}
              >
                {planItemAddFrequencyNum}
              </ThemedText>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Mărește numărul de notificări"
              onPress={() => {
                const n = Math.min(6, planItemAddFrequencyNum + 1);
                setPlanItemAddFrequencyNum(n);
                setPlanItemAddTimes((prev) => {
                  if (prev.length >= n) return prev;
                  return [...prev, ...DEFAULT_TIMES.slice(prev.length, n)];
                });
              }}
              disabled={planItemAddFrequencyNum >= 6}
              style={[
                styles.input,
                {
                  flex: 0,
                  minWidth: 48,
                  alignItems: "center",
                  justifyContent: "center",
                  borderColor: "rgba(127,127,127,0.25)",
                  opacity: planItemAddFrequencyNum >= 6 ? 0.5 : 1,
                },
              ]}
            >
              <ThemedText
                style={{ fontSize: 20, fontWeight: "600", color: tint }}
              >
                +
              </ThemedText>
            </TouchableOpacity>
          </View>

          {planItemAddFrequencyNum > 0 && (
            <>
              <ThemedText style={styles.label}>Ore notificări</ThemedText>
              {Array.from({ length: planItemAddFrequencyNum }).map((_, i) => (
                <View
                  key={i}
                  style={{
                    marginBottom: i < planItemAddFrequencyNum - 1 ? 8 : 0,
                  }}
                >
                  <ThemedText
                    style={[styles.label, { opacity: 0.9, marginBottom: 4 }]}
                  >
                    Ora {i + 1}
                  </ThemedText>
                  {Platform.OS === "web" || !NativeDateTimePicker ? (
                    <TextInput
                      value={planItemAddTimes[i] ?? ""}
                      onChangeText={(val) => {
                        setPlanItemAddTimes((prev) => {
                          const next = [...prev];
                          next[i] = val;
                          return next;
                        });
                      }}
                      placeholder="HH:mm"
                      placeholderTextColor="rgba(127,127,127,0.7)"
                      style={[
                        styles.input,
                        {
                          color: Colors[colorScheme].text,
                          borderColor: "rgba(127,127,127,0.25)",
                        },
                      ]}
                    />
                  ) : (
                    <>
                      <TouchableOpacity
                        accessibilityRole="button"
                        onPress={() => {
                          setPlanItemAddTimePart(
                            parseTimeToDate(planItemAddTimes[i] ?? "08:00"),
                          );
                          setPlanItemAddTimePickerIndex(i);
                          setShowPlanItemAddTimePicker(true);
                        }}
                        style={[
                          styles.input,
                          {
                            justifyContent: "center",
                            borderColor: "rgba(127,127,127,0.25)",
                            backgroundColor: "transparent",
                          },
                        ]}
                      >
                        <ThemedText style={{ color: Colors[colorScheme].text }}>
                          {planItemAddTimes[i]?.trim()
                            ? planItemAddTimes[i]
                            : "Alege ora"}
                        </ThemedText>
                      </TouchableOpacity>
                      {showPlanItemAddTimePicker &&
                        planItemAddTimePickerIndex === i &&
                        planItemAddTimePart && (
                          <View style={{ marginTop: 6 }}>
                            <NativeDateTimePicker
                              value={planItemAddTimePart}
                              mode="time"
                              display={
                                Platform.OS === "ios" ? "spinner" : "default"
                              }
                              onChange={(_event: unknown, selected?: Date) => {
                                if (Platform.OS === "android") {
                                  setShowPlanItemAddTimePicker(false);
                                  setPlanItemAddTimePickerIndex(null);
                                }
                                if (selected) {
                                  setPlanItemAddTimePart(selected);
                                  setPlanItemAddTimes((prev) => {
                                    const next = [...prev];
                                    next[i] = formatTimeInput(selected);
                                    return next;
                                  });
                                }
                              }}
                            />
                            {Platform.OS === "ios" && (
                              <TouchableOpacity
                                accessibilityRole="button"
                                onPress={() => {
                                  setShowPlanItemAddTimePicker(false);
                                  setPlanItemAddTimePickerIndex(null);
                                }}
                                style={[
                                  styles.secondaryButton,
                                  { borderColor: tint, marginTop: 8 },
                                ]}
                              >
                                <ThemedText
                                  style={[
                                    styles.secondaryButtonText,
                                    { color: tint },
                                  ]}
                                >
                                  OK
                                </ThemedText>
                              </TouchableOpacity>
                            )}
                          </View>
                        )}
                    </>
                  )}
                </View>
              ))}
            </>
          )}

          <ThemedText style={styles.label}>Instrucțiuni (opțional)</ThemedText>
          <TextInput
            value={planItemAddInstructions}
            onChangeText={setPlanItemAddInstructions}
            placeholder="ex: la masă"
            placeholderTextColor="rgba(127,127,127,0.7)"
            multiline
            style={[
              styles.input,
              {
                color: Colors[colorScheme].text,
                borderColor: "rgba(127,127,127,0.25)",
                minHeight: 60,
              },
            ]}
          />

          <TouchableOpacity
            accessibilityRole="button"
            disabled={
              planItemAddSaving || !planItemAddName.trim() || !activePlan
            }
            onPress={async () => {
              if (!activePlan) return;
              setPlanItemAddSaving(true);
              try {
                await addPlanItem(activePlan.id, {
                  name: planItemAddName.trim(),
                  type: planItemAddType,
                  dosage: planItemAddDosage.trim(),
                  frequency: `${planItemAddFrequencyNum}x/zi`,
                  timeOfDay: planItemAddTimes
                    .slice(0, planItemAddFrequencyNum)
                    .filter(Boolean)
                    .join(", "),
                  instructions: planItemAddInstructions.trim(),
                });
                toastSuccess(
                  "Element adăugat în plan. Notificările vor veni la orele setate.",
                );
                setPlanItemAddOpen(false);
                setPlanItemAddName("");
                setPlanItemAddType("medication");
                setPlanItemAddDosage("");
                setPlanItemAddFrequencyNum(1);
                setPlanItemAddTimes(["08:00"]);
                setPlanItemAddTimePickerIndex(null);
                setPlanItemAddInstructions("");
              } catch (e) {
                const msg = (e as Error)?.message ?? "";
                const isRls =
                  /row-level security|permission denied|policy/i.test(msg);
                toastError(
                  isRls
                    ? "Permisiuni insuficiente. Rulează scriptul din supabase/rls-treatment-items-patient.sql în Supabase (SQL Editor)."
                    : msg || "Nu s-a putut adăuga. Verifică conexiunea.",
                );
              } finally {
                setPlanItemAddSaving(false);
              }
            }}
            style={[
              styles.primaryButton,
              {
                marginTop: 8,
                opacity:
                  planItemAddSaving || !planItemAddName.trim() || !activePlan
                    ? 0.6
                    : 1,
              },
            ]}
          >
            <ThemedText style={styles.primaryButtonText}>
              {!activePlan
                ? "Ai nevoie de un plan activ"
                : planItemAddSaving
                  ? "Se adaugă…"
                  : "Adaugă în plan"}
            </ThemedText>
          </TouchableOpacity>
        </View>
      </DetailDrawer>

      <DetailDrawer
        open={planInfoDrawerOpen}
        title="Cum se folosește planul de tratament"
        onClose={() => setPlanInfoDrawerOpen(false)}
      >
        <View style={{ gap: 16 }}>
          <ThemedText type="defaultSemiBold">
            Adăugare element în plan
          </ThemedText>
          <ThemedText style={{ opacity: 0.9 }}>
            Apasă pe „Adaugă element în plan”. Completează numele (ex:
            Metformin, Insulină bazală), tipul (insulină, medicație sau altul),
            dozajul și eventual instrucțiunile. Apoi setează câte notificări pe
            zi vrei (1–6) și orele la care să primești reamintiri.
          </ThemedText>

          <ThemedText type="defaultSemiBold">Notificări</ThemedText>
          <ThemedText style={{ opacity: 0.9 }}>
            După ce salvezi un element, aplicația programează notificări la
            orele alese (ex: 08:00, 14:00, 21:00). Vei primi reamintiri pe
            dispozitiv la aceste ore ca să nu uiți tratamentul.
          </ThemedText>

          <ThemedText type="defaultSemiBold">Editare și ștergere</ThemedText>
          <ThemedText style={{ opacity: 0.9 }}>
            Apasă pe un element din listă pentru a deschide detaliile. Poți
            modifica datele sau șterge elementul. Notificările se actualizează
            automat după salvare.
          </ThemedText>
        </View>
      </DetailDrawer>

      <DetailDrawer
        open={treatmentInfoDrawerOpen}
        title="Cum se folosește Tratamentul"
        onClose={() => setTreatmentInfoDrawerOpen(false)}
      >
        <View style={{ gap: 16 }}>
          <ThemedText type="defaultSemiBold">Adăugare tratament</ThemedText>
          <ThemedText style={{ opacity: 0.9 }}>
            Alege tipul: Insulină sau Medicație. La insulină, selectează Bazală
            sau Rapidă și introdu doza în unități (U). La medicație, scrie
            numele medicamentului și doza (ex: mg). Completează data și ora când
            ai luat/ai administrat tratamentul și eventual note. Apasă „Adaugă
            tratament” pentru salvare.
          </ThemedText>

          <ThemedText type="defaultSemiBold">Lista de tratamente</ThemedText>
          <ThemedText style={{ opacity: 0.9 }}>
            Tratamentele adăugate apar mai jos, cu data și ora. Poți șterge un
            tratament din listă apăsând pe butonul de ștergere de pe fiecare
            rând.
          </ThemedText>

          <ThemedText type="defaultSemiBold">Deosebire față de Plan</ThemedText>
          <ThemedText style={{ opacity: 0.9 }}>
            Secțiunea Tratament înregistrează evenimente concrete (când ai luat
            medicamentul). Planul de tratament definește ce trebuie luat și la
            ce ore, cu notificări pentru reamintiri.
          </ThemedText>
        </View>
      </DetailDrawer>

      <DetailDrawer
        open={mealsInfoDrawerOpen}
        title="Cum se folosește Mese"
        onClose={() => setMealsInfoDrawerOpen(false)}
      >
        <View style={{ gap: 16 }}>
          <ThemedText type="defaultSemiBold">Interpretează cu AI</ThemedText>
          <ThemedText style={{ opacity: 0.9 }}>
            Poți descrie mâncarea în câmpul de descriere (ex: „salată cu pui”)
            sau atașa o poză din galerie/cameră. Apasă microfonul pentru
            recunoaștere vocală. AI-ul estimează carbohidrații și poate completa
            automat câmpurile; poți corecta apoi manual dacă e cazul.
          </ThemedText>

          <ThemedText type="defaultSemiBold">Completare manuală</ThemedText>
          <ThemedText style={{ opacity: 0.9 }}>
            Alege momentul (Nemâncat, Înainte/După masă, La culcare), introdu
            carbohidrații (g) și eventual caloriile. Data și ora se pot seta
            manual. Apasă „Adaugă masă” pentru salvare.
          </ThemedText>

          <ThemedText type="defaultSemiBold">Lista de mese</ThemedText>
          <ThemedText style={{ opacity: 0.9 }}>
            Mesele adăugate apar mai jos. Poți șterge o înregistrare din listă
            dacă ai introdus-o greșit. Datele te ajută să urmărești aportul de
            carbohidrați și să corelezi cu glicemia.
          </ThemedText>
        </View>
      </DetailDrawer>

      <DetailDrawer
        open={glucoseInfoDrawerOpen}
        title="Cum se folosește Glucoză"
        onClose={() => setGlucoseInfoDrawerOpen(false)}
      >
        <View style={{ gap: 16 }}>
          <ThemedText type="defaultSemiBold">Adăugare măsurătoare</ThemedText>
          <ThemedText style={{ opacity: 0.9 }}>
            Introdu valoarea glicemiei în câmpul Glucoză (în {unit}). Alege
            contextul: Nemâncat, Înainte de masă, După masă sau La culcare.
            Setează data și ora măsurătorii și eventual o notă. Apasă „Adaugă”
            pentru salvare.
          </ThemedText>

          <ThemedText type="defaultSemiBold">Lista de măsurători</ThemedText>
          <ThemedText style={{ opacity: 0.9 }}>
            Măsurătorile apar mai jos cu data, ora și contextul. Poți șterge o
            înregistrare dacă e greșită. Graficele și statisticile din app
            folosesc aceste date pentru a-ți arăta evoluția glicemiei.
          </ThemedText>

          <ThemedText type="defaultSemiBold">Unitate</ThemedText>
          <ThemedText style={{ opacity: 0.9 }}>
            Unitatea (mg/dL sau mmol/L) se setează în Setări. Toate valorile noi
            se introduc și se afișează în unitatea aleasă.
          </ThemedText>
        </View>
      </DetailDrawer>
    </ParallaxScrollView>
  );
}

const styles = StyleSheet.create({
  header: {
    flex: 1,
    padding: 24,
    justifyContent: "flex-end",
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  card: {
    borderRadius: 16,
    padding: 18,
    gap: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(127,127,127,0.25)",
  },
  errorCard: {
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 4,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(239, 68, 68, 0.35)",
    backgroundColor: "rgba(239, 68, 68, 0.08)",
  },
  errorText: {
    opacity: 0.9,
    lineHeight: 20,
  },
  row: {
    flexDirection: "row",
    gap: 12,
  },
  label: {
    opacity: 0.8,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    fontSize: 16,
    minHeight: 48,
  },
  pills: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  pill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 12,
    paddingHorizontal: 14,
    minHeight: 48,
    justifyContent: "center",
  },
  primaryButton: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: "center",
    marginTop: 4,
    minHeight: 48,
    justifyContent: "center",
  },
  primaryButtonText: {
    color: "white",
    fontWeight: "800",
  },
  secondaryButton: {
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: "center",
    borderWidth: 1,
    minHeight: 48,
    justifyContent: "center",
  },
  secondaryButtonText: {
    fontWeight: "800",
  },
  separator: {
    height: 12,
  },
  entryRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  deleteButton: {
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 12,
    minHeight: 48,
    justifyContent: "center",
  },
  aiCard: {
    borderRadius: 16,
    padding: 12,
    gap: 12,
    borderWidth: 1,
  },
  aiHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  aiMiniLabel: {
    opacity: 0.85,
    fontWeight: "700",
  },
  aiActionsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  aiPrimaryButton: {
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  aiPrimaryButtonText: {
    color: "white",
    fontWeight: "900",
  },
  aiError: {
    color: "#ef4444",
    fontWeight: "800",
  },
  mealItemCard: {
    gap: 10,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  mealRow1: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  mealRow2: {
    opacity: 0.95,
  },
  mealRow3: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  mealThumbSmall: {
    width: 52,
    height: 52,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(127,127,127,0.25)",
  },
  consentCta: {
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    minHeight: 48,
    justifyContent: "center",
  },
});
