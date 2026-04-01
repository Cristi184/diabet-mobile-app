import { NativeEventEmitter, NativeModules, Platform } from "react-native";

type SimpleraNotificationPayload = {
  packageName?: string;
  text?: string;
  timestamp?: number;
  hasDigit?: boolean;
  status?: string;
};

export type SimpleraGlucoseReading = {
  value: number;
  unit: "mg/dL" | "mmol/L";
  timestamp: number;
  rawText: string;
};

const MODULE_NAME = "SimpleraNotificationModule";
const EVENT_NAME = "SimpleraNotification";
type SimpleraNativeModule = {
  addListener?: (eventType: string) => void;
  removeListeners?: (count: number) => void;
  isNotificationAccessEnabled?: () => Promise<boolean>;
  openNotificationAccessSettings?: () => void;
};

function getNativeModule(): SimpleraNativeModule | null {
  return (NativeModules[MODULE_NAME] as SimpleraNativeModule | undefined) ?? null;
}

export async function isSimpleraNotificationAccessEnabled(): Promise<boolean> {
  if (Platform.OS !== "android") return true;
  const nativeModule = getNativeModule();
  if (!nativeModule?.isNotificationAccessEnabled) return false;
  try {
    return Boolean(await nativeModule.isNotificationAccessEnabled());
  } catch {
    return false;
  }
}

export function openSimpleraNotificationAccessSettings(): void {
  if (Platform.OS !== "android") return;
  const nativeModule = getNativeModule();
  try {
    nativeModule?.openNotificationAccessSettings?.();
  } catch {
    // ignore
  }
}

export function addSimpleraNotificationDebugListener(): { remove: () => void } {
  if (Platform.OS !== "android" || !__DEV__) return { remove: () => {} };

  const nativeModule = getNativeModule();
  if (!nativeModule) {
    console.warn("[Simplera] native module not found");
    return { remove: () => {} };
  }

  const emitter = new NativeEventEmitter(nativeModule as any);
  const sub = emitter.addListener(
    EVENT_NAME,
    (payload: SimpleraNotificationPayload) => {
      const pkg = payload?.packageName ?? "unknown";
      const text = payload?.text ?? "";
      const ts = payload?.timestamp ?? Date.now();
      const at = new Date(ts).toISOString();
      const status = payload?.status ?? "unknown";
      const hasDigit = payload?.hasDigit ? "digit" : "no-digit";
    },
  );

  return {
    remove: () => {
      try {
        sub.remove();
      } catch {
        // ignore
      }
    },
  };
}

function parseSimpleraGlucoseFromText(text: string): {
  value: number;
  unit: "mg/dL" | "mmol/L";
} | null {
  const t = text.trim();
  if (!t) return null;

  const mgMatch = t.match(/(\d{2,3}(?:[.,]\d+)?)\s*mg\s*\/?\s*d[l1]/i);
  if (mgMatch?.[1]) {
    const value = Number(mgMatch[1].replace(",", "."));
    if (Number.isFinite(value) && value > 0) {
      return { value, unit: "mg/dL" };
    }
  }

  const mmolMatch = t.match(/(\d{1,2}(?:[.,]\d+)?)\s*mmol\s*\/?\s*l/i);
  if (mmolMatch?.[1]) {
    const value = Number(mmolMatch[1].replace(",", "."));
    if (Number.isFinite(value) && value > 0) {
      return { value, unit: "mmol/L" };
    }
  }

  return null;
}

export function addSimpleraGlucoseIngestListener(
  onReading: (reading: SimpleraGlucoseReading) => void,
): { remove: () => void } {
  if (Platform.OS !== "android") return { remove: () => {} };

  const nativeModule = getNativeModule();
  if (!nativeModule) return { remove: () => {} };

  const emitter = new NativeEventEmitter(nativeModule as any);
  const sub = emitter.addListener(
    EVENT_NAME,
    (payload: SimpleraNotificationPayload) => {
      if (payload?.status !== "accepted") return;
      const text = payload?.text?.trim() ?? "";
      if (!text) return;
      const parsed = parseSimpleraGlucoseFromText(text);
      if (!parsed) return;
      const timestamp = payload?.timestamp ?? Date.now();
      onReading({
        value: parsed.value,
        unit: parsed.unit,
        timestamp,
        rawText: text,
      });
    },
  );

  return {
    remove: () => {
      try {
        sub.remove();
      } catch {
        // ignore
      }
    },
  };
}
