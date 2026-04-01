import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

export type NotificationPrefs = {
  morningEnabled: boolean;
  morningHour: number; // 0-23
  morningMinute: number; // 0-59
  afterMealEnabled: boolean;
  doctorMessagesEnabled: boolean;
  careTeamChangesEnabled: boolean;
  treatmentChangesEnabled: boolean;
  treatmentRemindersEnabled: boolean;
};

const PREFS_KEY = "glucontrol_notification_prefs_v1";
const MORNING_ID_KEY = "glucontrol_notification_morning_id_v1";
const TREATMENT_IDS_KEY = "glucontrol_notification_treatment_ids_v1";
const TREATMENT_FP_KEY = "glucontrol_notification_treatment_fp_v1";

let notifModulePromise: Promise<any> | null = null;
let handlerConfigured = false;
let androidChannelsConfigured = false;
let treatmentSyncChain: Promise<void> = Promise.resolve();
let didTreatmentHardCleanupThisRun = false;

async function getNotificationsModule(): Promise<any | null> {
  if (!notifModulePromise) {
    notifModulePromise = (async () => {
      try {
        // Lazy-load so Expo Go (Android) doesn't crash at import time.
        return await import("expo-notifications");
      } catch {
        return null;
      }
    })();
  }
  return notifModulePromise;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  morningEnabled: true,
  morningHour: 8,
  morningMinute: 0,
  afterMealEnabled: true,
  doctorMessagesEnabled: true,
  careTeamChangesEnabled: true,
  treatmentChangesEnabled: true,
  treatmentRemindersEnabled: true,
};

export type TreatmentReminderItem = {
  id: string;
  type: "medication" | "other" | "insulin";
  name: string;
  dosage: string;
  frequency: string;
  timeOfDay?: string;
  instructions?: string;
};

type TreatmentScheduleMap = Record<string, string>; // key -> notificationId

function norm(s: string) {
  return s.trim().toLowerCase();
}

/** Parse exact app format: comma-separated "HH:mm" (e.g. "21:25, 21:30"). Ensures each time is scheduled separately. */
function parseTimeOfDayCommaSeparated(
  timeOfDay: string,
): Array<{ hour: number; minute: number }> {
  const trimmed = timeOfDay.trim();
  if (!trimmed) return [];
  const parts = trimmed.split(/[,;]/).map((s) => s.trim().replace(/\s/g, ""));
  const result: Array<{ hour: number; minute: number }> = [];
  for (const part of parts) {
    const match = part.match(/^(\d{1,2}):(\d{2})$/);
    if (!match) continue;
    const hour = parseInt(match[1], 10);
    const minute = parseInt(match[2], 10);
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      result.push({ hour, minute });
    }
  }
  return result;
}

function parseTimesFromText(
  text: string,
): Array<{ hour: number; minute: number }> {
  // Prefer exact comma-separated HH:mm format (as saved by the plan UI)
  const fromAppFormat = parseTimeOfDayCommaSeparated(text);
  if (fromAppFormat.length > 0) return fromAppFormat;

  const t = norm(text);
  const matches = Array.from(t.matchAll(/(\d{1,2})[:.](\d{2})/g));
  const fromExplicit = matches
    .map((m) => ({ hour: Number(m[1]), minute: Number(m[2]) }))
    .filter(
      (x) => x.hour >= 0 && x.hour <= 23 && x.minute >= 0 && x.minute <= 59,
    );
  if (fromExplicit.length > 0) return fromExplicit;

  // Support patterns like "ora 8", "la 8", "8 am", "8pm" (avoid dosage like 500mg and frequency like "de 2 ori")
  const numeric: Array<{ hour: number; minute: number }> = [];
  const avoidUnits =
    /(?!\s*(?:mg|g|gr|ui|u|unit|units|tablete|comprimate|capsule))/;

  const prefixed = Array.from(
    t.matchAll(
      new RegExp(
        String.raw`\b(?:ora|la|at)\b\s*(\d{1,2})\s*(am|pm)?\b${avoidUnits.source}`,
        "g",
      ),
    ),
  );
  const meridiemOnly = Array.from(
    t.matchAll(
      new RegExp(String.raw`\b(\d{1,2})\s*(am|pm)\b${avoidUnits.source}`, "g"),
    ),
  );

  for (const m of [...prefixed, ...meridiemOnly]) {
    const rawH = Number(m[1]);
    if (!Number.isFinite(rawH)) continue;
    let hour = rawH;
    const mer = m[2] ? norm(m[2]) : null;
    if (mer === "pm" && hour >= 1 && hour <= 11) hour += 12;
    if (mer === "am" && hour === 12) hour = 0;
    if (hour >= 0 && hour <= 23) numeric.push({ hour, minute: 0 });
  }
  if (numeric.length > 0) return numeric;

  // Keywords (RO + EN-ish)
  const out: Array<{ hour: number; minute: number }> = [];
  const add = (hour: number, minute = 0) => out.push({ hour, minute });
  if (t.includes("diminea") || t.includes("morning")) add(8, 0);
  if (
    t.includes("pranz") ||
    t.includes("prânz") ||
    t.includes("noon") ||
    t.includes("lunch")
  )
    add(13, 0);
  if (t.includes("amiaza") || t.includes("după-amiază") || t.includes("after"))
    add(16, 0);
  if (t.includes("seara") || t.includes("evening")) add(20, 0);
  if (t.includes("culcare") || t.includes("bed")) add(22, 0);
  return out;
}

function parseTimesFromFrequency(
  freq: string,
): Array<{ hour: number; minute: number }> {
  const f = norm(freq);
  // 2x/day, twice daily
  if (
    /\b2\b/.test(f) ||
    f.includes("twice") ||
    f.includes("de 2") ||
    f.includes("2x")
  ) {
    return [
      { hour: 8, minute: 0 },
      { hour: 20, minute: 0 },
    ];
  }
  // 3x/day, three times
  if (
    /\b3\b/.test(f) ||
    f.includes("three") ||
    f.includes("de 3") ||
    f.includes("3x")
  ) {
    return [
      { hour: 8, minute: 0 },
      { hour: 13, minute: 0 },
      { hour: 20, minute: 0 },
    ];
  }
  // once daily
  return [{ hour: 9, minute: 0 }];
}

async function getTreatmentScheduleMap(): Promise<TreatmentScheduleMap> {
  const raw = await AsyncStorage.getItem(TREATMENT_IDS_KEY);
  if (!raw) return {};
  try {
    return (JSON.parse(raw) ?? {}) as TreatmentScheduleMap;
  } catch {
    return {};
  }
}

async function setTreatmentScheduleMap(
  map: TreatmentScheduleMap,
): Promise<void> {
  await AsyncStorage.setItem(TREATMENT_IDS_KEY, JSON.stringify(map));
}

async function cancelMany(ids: string[]): Promise<void> {
  const Notifications = await getNotificationsModule();
  if (!Notifications) return;
  await Promise.all(
    ids.map(async (id) => {
      try {
        await Notifications.cancelScheduledNotificationAsync(id);
      } catch {
        // ignore
      }
    }),
  );
}

async function cancelAllTreatmentRemindersHard(): Promise<void> {
  const Notifications = await getNotificationsModule();
  if (!Notifications) return;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    const ids = (scheduled ?? [])
      .filter((n: any) => n?.content?.data?.href === "/(tabs)/logs?tab=plan")
      .map((n: any) => n?.identifier)
      .filter(Boolean);
    if (ids.length) await cancelMany(ids);
  } catch {
    // ignore
  }
}

export async function cancelAllTreatmentReminders(): Promise<void> {
  // Cancel also "orphan" schedules that might not be tracked in AsyncStorage (e.g. from previous races).
  await cancelAllTreatmentRemindersHard();
  const map = await getTreatmentScheduleMap();
  const ids = Object.values(map);
  await cancelMany(ids);
  await setTreatmentScheduleMap({});
  await AsyncStorage.removeItem(TREATMENT_FP_KEY);
}

async function syncTreatmentDoseRemindersInner(params: {
  planId: string | null;
  planTitle?: string;
  items: TreatmentReminderItem[];
}): Promise<void> {
  const prefs = await getNotificationPrefs();
  if (!prefs.treatmentRemindersEnabled) {
    await cancelAllTreatmentReminders();
    return;
  }

  if (!params.planId) {
    await cancelAllTreatmentReminders();
    return;
  }

  // Build a stable fingerprint to avoid rescheduling on every poll.
  const fp = `${params.planId}:${params.items
    .slice(0, 20)
    .map(
      (it) =>
        `${it.id}:${it.type}:${it.name}:${it.dosage}:${it.frequency}:${it.timeOfDay ?? ""}`,
    )
    .sort()
    .join("|")}`;

  // One-time hard cleanup per app run to remove existing duplicates/orphans.
  // Then we force a resync by clearing the stored map + fingerprint.
  if (!didTreatmentHardCleanupThisRun) {
    didTreatmentHardCleanupThisRun = true;
    await cancelAllTreatmentRemindersHard();
    await setTreatmentScheduleMap({});
    await AsyncStorage.removeItem(TREATMENT_FP_KEY);
  } else {
    const prevFp = await AsyncStorage.getItem(TREATMENT_FP_KEY);
    if (prevFp && prevFp === fp) return;
  }

  const ok = await ensureNotificationsReady();
  if (!ok) return;
  const Notifications = await getNotificationsModule();
  if (!Notifications) return;

  const scheduleMap = await getTreatmentScheduleMap();

  // Desired schedules (cap to avoid scheduling too many)
  const desiredKeys = new Set<string>();
  const desired: Array<{
    key: string;
    hour: number;
    minute: number;
    item: TreatmentReminderItem;
  }> = [];
  for (const item of params.items.slice(0, 20)) {
    // Real data may store insulin as "insulin" or even "other".
    // We schedule if it's medication/insulin OR has an explicit time_of_day.
    const hasExplicitTime = Boolean(item.timeOfDay?.trim());
    const shouldSchedule =
      item.type === "medication" ||
      item.type === "insulin" ||
      (item.type === "other" && hasExplicitTime);
    if (!shouldSchedule) continue;
    const times = item.timeOfDay?.trim()
      ? parseTimesFromText(item.timeOfDay)
      : parseTimesFromFrequency(item.frequency);
    const unique = new Map(
      times.map((t) => [`${t.hour}:${t.minute}`, t] as const),
    );
    for (const t of unique.values()) {
      const key = `treat:${params.planId}:${item.id}:${t.hour}:${t.minute}`;
      desiredKeys.add(key);
      desired.push({ key, hour: t.hour, minute: t.minute, item });
    }
  }

  // Cancel schedules that are no longer desired OR belong to another plan
  const toCancelKeys = Object.keys(scheduleMap).filter(
    (k) => !desiredKeys.has(k) || !k.startsWith(`treat:${params.planId}:`),
  );
  const toCancelIds = toCancelKeys.map((k) => scheduleMap[k]).filter(Boolean);
  if (toCancelIds.length) {
    await cancelMany(toCancelIds);
    toCancelKeys.forEach((k) => delete scheduleMap[k]);
  }

  // Create missing schedules. We pass exact hour/minute; on Android the app has
  // SCHEDULE_EXACT_ALARM (app.json) to reduce the ~1 min delay from Doze/batching.
  for (const d of desired) {
    if (scheduleMap[d.key]) continue;
    const title = "Memento tratament";
    const body = `E timpul să iei ${d.item.name}${d.item.dosage ? ` (${d.item.dosage})` : ""}.`;
    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data: { href: "/(tabs)/logs?tab=plan" },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: d.hour,
        minute: d.minute,
        repeats: true,
        channelId: "reminders",
      },
    });
    scheduleMap[d.key] = id;
  }

  await setTreatmentScheduleMap(scheduleMap);
  await AsyncStorage.setItem(TREATMENT_FP_KEY, fp);
}

export async function syncTreatmentDoseReminders(params: {
  planId: string | null;
  planTitle?: string;
  items: TreatmentReminderItem[];
}): Promise<void> {
  // Serialize syncs to avoid parallel scheduling (which creates duplicates/orphans).
  treatmentSyncChain = treatmentSyncChain
    .catch(() => {
      // keep chain alive
    })
    .then(() => syncTreatmentDoseRemindersInner(params));
  return treatmentSyncChain;
}

export async function getNotificationPrefs(): Promise<NotificationPrefs> {
  const raw = await AsyncStorage.getItem(PREFS_KEY);
  if (!raw) return DEFAULT_NOTIFICATION_PREFS;
  try {
    const parsed = JSON.parse(raw) as Partial<NotificationPrefs>;
    return { ...DEFAULT_NOTIFICATION_PREFS, ...parsed };
  } catch {
    return DEFAULT_NOTIFICATION_PREFS;
  }
}

export async function setNotificationPrefs(
  prefs: NotificationPrefs,
): Promise<void> {
  await AsyncStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}

export async function ensureNotificationsReady(): Promise<boolean> {
  const Notifications = await getNotificationsModule();
  if (!Notifications) return false;

  // Foreground behavior (configure once)
  if (!handlerConfigured) {
    handlerConfigured = true;
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        // SDK 54+: shouldShowAlert is deprecated
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  }

  try {
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted") {
      const req = await Notifications.requestPermissionsAsync();
      if (req.status !== "granted") return false;
    }
  } catch {
    return false;
  }

  if (Platform.OS === "android") {
    try {
      if (!androidChannelsConfigured) {
        androidChannelsConfigured = true;
        await Notifications.setNotificationChannelAsync("reminders", {
          name: "Mementouri",
          // Higher importance so reminders are visible/reliable on more Android setups.
          importance: Notifications.AndroidImportance.HIGH,
        });
        await Notifications.setNotificationChannelAsync("messages", {
          name: "Mesaje",
          importance: Notifications.AndroidImportance.HIGH,
        });
      }
    } catch {
      // ignore
    }
  }

  return true;
}

export function notificationToHref(data: unknown): string | null {
  const d = data as any;
  const href = typeof d?.href === "string" ? d.href : null;
  return href;
}

export async function addNotificationHrefListener(
  onHref: (href: string) => void,
): Promise<{ remove: () => void }> {
  const Notifications = await getNotificationsModule();
  if (!Notifications) return { remove: () => {} };

  try {
    const sub = Notifications.addNotificationResponseReceivedListener(
      (resp: any) => {
        const href = notificationToHref(
          resp?.notification?.request?.content?.data,
        );
        if (href) onHref(href);
      },
    );
    return { remove: () => sub.remove() };
  } catch {
    return { remove: () => {} };
  }
}

export async function scheduleMorningReminder(
  hour: number,
  minute: number,
): Promise<void> {
  const ok = await ensureNotificationsReady();
  if (!ok) return;

  const Notifications = await getNotificationsModule();
  if (!Notifications) return;

  const prevId = await AsyncStorage.getItem(MORNING_ID_KEY);
  if (prevId) {
    try {
      await Notifications.cancelScheduledNotificationAsync(prevId);
    } catch {
      // ignore
    }
  }

  const id = await Notifications.scheduleNotificationAsync({
    content: {
      title: "Bună dimineața!",
      body: "Cât ai glicemia în dimineața asta?",
      data: { href: "/(tabs)/logs?tab=glucose&focus=value" },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour,
      minute,
      repeats: true,
      channelId: "reminders",
    },
  });

  await AsyncStorage.setItem(MORNING_ID_KEY, id);
}

export async function cancelMorningReminder(): Promise<void> {
  const Notifications = await getNotificationsModule();
  if (!Notifications) return;
  const prevId = await AsyncStorage.getItem(MORNING_ID_KEY);
  if (!prevId) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(prevId);
  } finally {
    await AsyncStorage.removeItem(MORNING_ID_KEY);
  }
}

export async function scheduleAfterMealReminder(
  mealTimestampMs: number,
): Promise<void> {
  const ok = await ensureNotificationsReady();
  if (!ok) return;

  const Notifications = await getNotificationsModule();
  if (!Notifications) return;

  const triggerAt = new Date(mealTimestampMs + 2 * 60 * 60 * 1000);
  await Notifications.scheduleNotificationAsync({
    content: {
      title: "După masă",
      body: "Au trecut 2 ore. Cât e glicemia după masă?",
      data: { href: "/(tabs)/logs?tab=glucose&focus=value&meal=after" },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: triggerAt,
      channelId: "reminders",
    },
  });
}

export async function notifyDoctorMessage(): Promise<void> {
  const ok = await ensureNotificationsReady();
  if (!ok) return;
  const Notifications = await getNotificationsModule();
  if (!Notifications) return;
  await Notifications.scheduleNotificationAsync({
    content: {
      title: "Mesaj nou de la doctor",
      body: "Ai primit un mesaj nou.",
      data: { href: "/(tabs)/messages" },
    },
    trigger: null,
  });
}

export async function notifyTreatmentChanged(): Promise<void> {
  const ok = await ensureNotificationsReady();
  if (!ok) return;
  const Notifications = await getNotificationsModule();
  if (!Notifications) return;
  await Notifications.scheduleNotificationAsync({
    content: {
      title: "Tratamentul a fost actualizat",
      body: "Planul de tratament a fost modificat.",
      data: { href: "/(tabs)/logs?tab=plan" },
    },
    trigger: null,
  });
}

export async function notifyCareTeamChanged(params?: {
  name?: string;
  role?: string;
}): Promise<void> {
  const ok = await ensureNotificationsReady();
  if (!ok) return;
  const Notifications = await getNotificationsModule();
  if (!Notifications) return;

  const who = params?.name?.trim() ? params.name.trim() : "un specialist";
  const role = params?.role?.trim() ? params.role.trim() : "echipa medicală";
  await Notifications.scheduleNotificationAsync({
    content: {
      title: "Echipă medicală",
      body: `Ai fost conectat cu ${who} (${role}).`,
      data: { href: "/care-team" },
    },
    trigger: null,
  });
}
