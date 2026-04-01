import DateTimePicker from "@react-native-community/datetimepicker";
import { format } from "date-fns";
import * as FileSystem from "expo-file-system/legacy";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
    AppState,
    Platform,
    Share,
    StyleSheet,
    Switch,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";

const NativeDateTimePicker = Platform.OS === "web" ? null : DateTimePicker;

import { DetailDrawer } from "@/components/detail-drawer";
import ParallaxScrollView from "@/components/parallax-scroll-view";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { Colors } from "@/constants/theme";
import { useAuth } from "@/contexts/auth";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { consentAPI, exportAPI, type UserConsentRow } from "@/lib/api";
import {
    cancelMorningReminder,
    DEFAULT_NOTIFICATION_PREFS,
    ensureNotificationsReady,
    getNotificationPrefs,
    scheduleMorningReminder,
    setNotificationPrefs,
    syncTreatmentDoseReminders,
} from "@/lib/notifications";
import {
    isSimpleraNotificationAccessEnabled,
    openSimpleraNotificationAccessSettings,
} from "@/lib/simplera-listener";
import { GlucoseUnit, useAppStore } from "@/store/app-store";
import { exportedDataToHtml } from "@/utils/export-pdf";
import { toastError, toastSuccess } from "@/utils/toast";
import { router } from "expo-router";

let Print: typeof import("expo-print") | null = null;
let Sharing: typeof import("expo-sharing") | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Print = require("expo-print");
} catch {
  Print = null;
}
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Sharing = require("expo-sharing");
} catch {
  Sharing = null;
}

export default function SettingsScreen() {
  const { unit, setUnit, profile, updateProfile, activePlan, planItems } =
    useAppStore();
  const {
    user,
    hasHealthDataConsent,
    refreshHealthConsent,
    updateProfile: updateSupabaseProfile,
    updatePassword,
    deleteAccount,
    signOut,
  } = useAuth();
  const colorScheme = useColorScheme() ?? "light";
  const tint = Colors[colorScheme].tint;

  const isMmol = unit === "mmol/L";

  const onToggleUnits = (nextIsMmol: boolean) => {
    const next: GlucoseUnit = nextIsMmol ? "mmol/L" : "mg/dL";
    setUnit(next);
  };

  const [fullName, setFullName] = useState(
    (user?.user_metadata as any)?.full_name ?? profile.fullName,
  );
  const [email, setEmail] = useState(user?.email ?? "");
  const [diabetesType, setDiabetesType] = useState(
    (user?.user_metadata as any)?.diabetes_type ?? profile.diabetesType ?? "",
  );
  const [dateOfBirthText, setDateOfBirthText] = useState(
    ((user?.user_metadata as any)?.date_of_birth ?? "") as string,
  );
  const [weightText, setWeightText] = useState(
    ((user?.user_metadata as any)?.weight ??
      profile.weightKg?.toString() ??
      "") as string,
  );
  const computedAgeLabel = useMemo(() => {
    if (!dateOfBirthText?.trim()) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirthText.trim())) return null;
    const dob = new Date(dateOfBirthText.trim());
    const now = new Date();
    if (!Number.isFinite(dob.getTime()) || dob.getTime() > now.getTime())
      return null;
    const ageYears =
      now.getFullYear() -
      dob.getFullYear() -
      (now.getMonth() < dob.getMonth() ||
      (now.getMonth() === dob.getMonth() && now.getDate() < dob.getDate())
        ? 1
        : 0);
    if (!Number.isFinite(ageYears)) return null;
    return `${ageYears}`;
  }, [dateOfBirthText]);

  const [busyProfile, setBusyProfile] = useState(false);
  const [busyPassword, setBusyPassword] = useState(false);
  const [busyDelete, setBusyDelete] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const [passwordDrawer, setPasswordDrawer] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [deleteDrawer, setDeleteDrawer] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [consents, setConsents] = useState<UserConsentRow[]>([]);
  const [consentLoading, setConsentLoading] = useState(false);
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [withdrawConfirmDrawer, setWithdrawConfirmDrawer] = useState(false);

  const [notifPrefs, setNotifPrefs] = useState(DEFAULT_NOTIFICATION_PREFS);
  const [notifReady, setNotifReady] = useState<boolean | null>(null);
  const [simpleraAccessEnabled, setSimpleraAccessEnabled] = useState<
    boolean | null
  >(Platform.OS === "android" ? null : true);
  const [showMorningPicker, setShowMorningPicker] = useState(false);
  const [webMorningText, setWebMorningText] = useState("");
  const [showDobPicker, setShowDobPicker] = useState(false);
  const [dobDatePart, setDobDatePart] = useState<Date | null>(null);

  const canSaveProfile = useMemo(() => fullName.trim().length > 0, [fullName]);
  const joinDate = user?.created_at
    ? new Date(user.created_at).toLocaleDateString("ro-RO", {
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : "Necunoscut";

  useEffect(() => {
    void (async () => {
      const prefs = await getNotificationPrefs();
      setNotifPrefs(prefs);
      setWebMorningText(
        `${String(prefs.morningHour).padStart(2, "0")}:${String(prefs.morningMinute).padStart(2, "0")}`,
      );
    })();
  }, []);

  const refreshSimpleraAccess = useCallback(async () => {
    if (Platform.OS !== "android") {
      setSimpleraAccessEnabled(true);
      return;
    }
    const enabled = await isSimpleraNotificationAccessEnabled();
    setSimpleraAccessEnabled(enabled);
  }, []);

  useEffect(() => {
    void refreshSimpleraAccess();

    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void refreshSimpleraAccess();
      }
    });

    return () => {
      sub.remove();
    };
  }, [refreshSimpleraAccess]);

  const loadConsents = useCallback(async () => {
    if (!user?.id) {
      setConsents([]);
      return;
    }
    setConsentLoading(true);
    try {
      const list = await consentAPI.getConsents(user.id);
      setConsents(list);
    } catch {
      setConsents([]);
    } finally {
      setConsentLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadConsents();
  }, [loadConsents]);

  const onEnableNotifications = async () => {
    const ok = await ensureNotificationsReady();
    setNotifReady(ok);
    return ok;
  };

  const onOpenSimpleraNotificationAccess = useCallback(() => {
    openSimpleraNotificationAccessSettings();
    toastSuccess(
      "Activează accesul la notificări pentru Glucontrol, apoi revino în aplicație.",
    );
  }, []);

  const saveMorningTime = async (hour: number, minute: number) => {
    const next = { ...notifPrefs, morningHour: hour, morningMinute: minute };
    setNotifPrefs(next);
    setWebMorningText(
      `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
    );
    await setNotificationPrefs(next);
    if (next.morningEnabled) {
      const ok = await onEnableNotifications();
      if (ok) await scheduleMorningReminder(hour, minute);
    }
  };

  return (
    <ParallaxScrollView
      headerBackgroundColor={{ light: "#FFF7EE", dark: "#2A1B10" }}
      headerImage={
        <View style={styles.header}>
          <View style={styles.headerRow}>
            <IconSymbol size={44} name="gearshape.fill" color={tint} />
            <View style={{ flex: 1 }}>
              <ThemedText type="title">Setări</ThemedText>
              <ThemedText style={{ opacity: 0.8 }}>
                Profil și preferințe
              </ThemedText>
            </View>
          </View>
        </View>
      }
    >
      <ThemedView style={styles.card}>
        <ThemedText type="subtitle">Profil</ThemedText>
        <ThemedText style={{ opacity: 0.75 }}>Membru din {joinDate}</ThemedText>

        {errorText ? (
          <ThemedText style={{ color: "#ef4444" }}>{errorText}</ThemedText>
        ) : null}

        <ThemedText style={styles.label}>Nume complet</ThemedText>
        <TextInput
          value={fullName}
          onChangeText={setFullName}
          placeholder="Numele tău"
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
          Tip diabet (prediabetes/type1/type2)
        </ThemedText>
        <TextInput
          value={diabetesType}
          onChangeText={setDiabetesType}
          placeholder="type2"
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

        <ThemedText style={styles.label}>Email</ThemedText>
        <TextInput
          value={email}
          onChangeText={setEmail}
          placeholder="email@exemplu.ro"
          placeholderTextColor="rgba(127,127,127,0.7)"
          autoCapitalize="none"
          keyboardType="email-address"
          style={[
            styles.input,
            {
              color: Colors[colorScheme].text,
              borderColor: "rgba(127,127,127,0.25)",
            },
          ]}
        />
        <ThemedText style={{ opacity: 0.7 }}>
          Schimbarea emailului poate necesita verificare.
        </ThemedText>

        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <ThemedText style={styles.label}>Data nașterii</ThemedText>
            {Platform.OS === "web" || !NativeDateTimePicker ? (
              <TextInput
                value={dateOfBirthText}
                onChangeText={setDateOfBirthText}
                placeholder="YYYY-MM-DD"
                autoCapitalize="none"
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
                    const parsed =
                      dateOfBirthText.trim() &&
                      /^\d{4}-\d{2}-\d{2}$/.test(dateOfBirthText.trim())
                        ? new Date(dateOfBirthText.trim())
                        : new Date(new Date().getFullYear() - 30, 0, 1);
                    setDobDatePart(
                      Number.isFinite(parsed.getTime())
                        ? parsed
                        : new Date(new Date().getFullYear() - 30, 0, 1),
                    );
                    setShowDobPicker(true);
                  }}
                  style={[
                    styles.input,
                    {
                      justifyContent: "center",
                      borderColor: "rgba(127,127,127,0.25)",
                    },
                  ]}
                >
                  <ThemedText
                    style={{
                      color: dateOfBirthText
                        ? Colors[colorScheme].text
                        : "rgba(127,127,127,0.7)",
                    }}
                  >
                    {dateOfBirthText.trim() ? dateOfBirthText : "Alege data"}
                  </ThemedText>
                </TouchableOpacity>
                {showDobPicker && dobDatePart && NativeDateTimePicker && (
                  <NativeDateTimePicker
                    value={dobDatePart}
                    mode="date"
                    display={Platform.OS === "ios" ? "spinner" : "default"}
                    maximumDate={new Date()}
                    onChange={(_, selected) => {
                      if (Platform.OS === "android") setShowDobPicker(false);
                      if (selected) {
                        setDobDatePart(selected);
                        setDateOfBirthText(format(selected, "yyyy-MM-dd"));
                      }
                    }}
                  />
                )}
                {Platform.OS === "ios" && showDobPicker && (
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => setShowDobPicker(false)}
                    style={[
                      styles.secondaryButton,
                      { borderColor: tint, marginTop: 8 },
                    ]}
                  >
                    <ThemedText
                      style={[styles.secondaryButtonText, { color: tint }]}
                    >
                      OK
                    </ThemedText>
                  </TouchableOpacity>
                )}
              </>
            )}
            {computedAgeLabel ? (
              <ThemedText style={{ opacity: 0.7 }}>
                Vârstă: {computedAgeLabel} ani
              </ThemedText>
            ) : null}
          </View>
          <View style={{ flex: 1 }}>
            <ThemedText style={styles.label}>Greutate (kg)</ThemedText>
            <TextInput
              value={weightText}
              onChangeText={setWeightText}
              placeholder="72"
              keyboardType="decimal-pad"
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

        <TouchableOpacity
          accessibilityRole="button"
          disabled={!canSaveProfile || busyProfile}
          onPress={() => {
            (async () => {
              setErrorText(null);
              setBusyProfile(true);
              try {
                // Update Supabase auth metadata (matches web app behavior).
                await updateSupabaseProfile({
                  email,
                  full_name: fullName.trim(),
                  diabetes_type: diabetesType,
                  date_of_birth: dateOfBirthText.trim(),
                  age: computedAgeLabel ?? "",
                  weight: weightText,
                });

                // Also keep local store profile in sync (used by dummy screens).
                const age =
                  computedAgeLabel != null &&
                  Number.isFinite(Number(computedAgeLabel))
                    ? Number(computedAgeLabel)
                    : undefined;
                const weightKg = Number.isFinite(
                  Number(weightText.replace(",", ".")),
                )
                  ? Number(weightText.replace(",", "."))
                  : undefined;
                updateProfile({
                  fullName: fullName.trim(),
                  diabetesType:
                    diabetesType === "prediabetes" ||
                    diabetesType === "type1" ||
                    diabetesType === "type2"
                      ? diabetesType
                      : "",
                  age,
                  weightKg,
                });
                toastSuccess("Profil salvat.");
              } catch (e) {
                const msg =
                  e instanceof Error ? e.message : "Eroare la salvare";
                setErrorText(msg);
                toastError(msg);
              } finally {
                setBusyProfile(false);
              }
            })();
          }}
          style={[
            styles.primaryButton,
            {
              backgroundColor: tint,
              opacity: canSaveProfile && !busyProfile ? 1 : 0.5,
            },
          ]}
        >
          <ThemedText style={styles.primaryButtonText}>
            {busyProfile ? "Se salvează..." : "Salvează profilul"}
          </ThemedText>
        </TouchableOpacity>
      </ThemedView>

      <ThemedView style={styles.card}>
        <ThemedText type="subtitle">Securitate</ThemedText>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => setPasswordDrawer(true)}
          style={[styles.secondaryButton, { borderColor: tint }]}
        >
          <ThemedText style={[styles.secondaryButtonText, { color: tint }]}>
            Schimbă parola
          </ThemedText>
        </TouchableOpacity>
      </ThemedView>

      <ThemedView style={styles.card}>
        <ThemedText type="subtitle">Consimțământ date de sănătate</ThemedText>
        <ThemedText style={{ opacity: 0.8 }}>
          Pentru a folosi jurnalele (glucoză, mese, analize, tratament) este
          necesar consimțământul explicit. Dacă retragi consimțământul, nu vom
          mai procesa date noi; înregistrările existente pot rămâne stocate dar
          blocate pentru procesare (conform politicii).
        </ThemedText>
        {consentLoading ? (
          <ThemedText style={{ opacity: 0.7 }}>Se încarcă…</ThemedText>
        ) : (
          <>
            <ThemedText style={{ opacity: 0.85 }}>
              Status:{" "}
              {hasHealthDataConsent === true
                ? "Acordat"
                : hasHealthDataConsent === false
                  ? "Retras / Neacordat"
                  : "—"}
            </ThemedText>
            {consents
              .filter((c) => c.consent_type === "health_data")
              .map((c) => (
                <ThemedText key={c.id} style={{ opacity: 0.75, fontSize: 13 }}>
                  Versiune {c.version} · {c.withdrawn_at ? "Retras" : "Acordat"}{" "}
                  la {new Date(c.granted_at).toLocaleDateString("ro-RO")}
                </ThemedText>
              ))}
            {hasHealthDataConsent === true ? (
              <TouchableOpacity
                accessibilityRole="button"
                disabled={withdrawBusy}
                onPress={() => setWithdrawConfirmDrawer(true)}
                style={[styles.secondaryButton, { borderColor: "#b91c1c" }]}
              >
                <ThemedText
                  style={[styles.secondaryButtonText, { color: "#b91c1c" }]}
                >
                  {withdrawBusy ? "Se procesează…" : "Retrage consimțământul"}
                </ThemedText>
              </TouchableOpacity>
            ) : null}
          </>
        )}
      </ThemedView>

      <ThemedView style={styles.card}>
        <ThemedText type="subtitle">Permisiuni aplicație</ThemedText>
        <ThemedText style={{ opacity: 0.8 }}>
          Cameră: când folosești funcțiile cu poză (mâncare, glucometru,
          analize), acceptă permisiunea de cameră.
        </ThemedText>
        <ThemedText style={{ opacity: 0.75 }}>
          Dacă ai blocat accidental: Setări telefon → Aplicații → Glucontrol →
          Permisiuni → Cameră → Permite.
        </ThemedText>

        {Platform.OS === "android" ? (
          <>
            <ThemedText style={{ opacity: 0.8, marginTop: 6 }}>
              Acces notificări Glucontrol:{" "}
              {simpleraAccessEnabled === null
                ? "Se verifică..."
                : simpleraAccessEnabled
                  ? "Activ"
                  : "Dezactivat"}
            </ThemedText>
            <ThemedText style={{ opacity: 0.75 }}>
              Activează acest acces dacă vrei ca aplicația să poată citi
              notificările senzorului și să importe automat valorile glicemiei.
            </ThemedText>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={onOpenSimpleraNotificationAccess}
              style={[styles.secondaryButton, { borderColor: tint }]}
            >
              <ThemedText
                style={[styles.secondaryButtonText, { color: tint }]}
              >
                {simpleraAccessEnabled
                  ? "Deschide setările de acces notificări"
                  : "Permite accesul la notificări"}
              </ThemedText>
            </TouchableOpacity>
          </>
        ) : null}
      </ThemedView>

      <ThemedView style={styles.card}>
        <ThemedText type="subtitle">Notificări</ThemedText>
        <ThemedText style={{ opacity: 0.8 }}>
          Mementouri și alerte (mesaje de la doctor, schimbări de tratament).
        </ThemedText>

        {notifReady === false ? (
          <ThemedText style={{ color: "#ef4444", marginTop: 8 }}>
            Permisiunea de notificări este dezactivată. Activeaz-o din setările
            telefonului.
          </ThemedText>
        ) : null}

        <View style={[styles.settingRow, { marginTop: 10 }]}>
          <ThemedText>Memento dimineața</ThemedText>
          <Switch
            value={notifPrefs.morningEnabled}
            onValueChange={(v) => {
              (async () => {
                const ok = await onEnableNotifications();
                if (!ok) return;
                const next = { ...notifPrefs, morningEnabled: v };
                setNotifPrefs(next);
                await setNotificationPrefs(next);
                if (v)
                  await scheduleMorningReminder(
                    next.morningHour,
                    next.morningMinute,
                  );
                else await cancelMorningReminder();
              })();
            }}
          />
        </View>

        <View style={styles.settingRow}>
          <ThemedText>Memento după masă (2 ore)</ThemedText>
          <Switch
            value={notifPrefs.afterMealEnabled}
            onValueChange={(v) => {
              (async () => {
                const ok = await onEnableNotifications();
                if (!ok) return;
                const next = { ...notifPrefs, afterMealEnabled: v };
                setNotifPrefs(next);
                await setNotificationPrefs(next);
              })();
            }}
          />
        </View>

        <View style={styles.settingRow}>
          <ThemedText>Mesaj nou de la doctor</ThemedText>
          <Switch
            value={notifPrefs.doctorMessagesEnabled}
            onValueChange={(v) => {
              (async () => {
                const ok = await onEnableNotifications();
                if (!ok) return;
                const next = { ...notifPrefs, doctorMessagesEnabled: v };
                setNotifPrefs(next);
                await setNotificationPrefs(next);
              })();
            }}
          />
        </View>

        <View style={styles.settingRow}>
          <ThemedText>Echipă medicală (conectări noi)</ThemedText>
          <Switch
            value={(notifPrefs as any).careTeamChangesEnabled ?? true}
            onValueChange={(v) => {
              (async () => {
                const ok = await onEnableNotifications();
                if (!ok) return;
                const next = {
                  ...notifPrefs,
                  careTeamChangesEnabled: v,
                } as any;
                setNotifPrefs(next);
                await setNotificationPrefs(next);
              })();
            }}
          />
        </View>

        <View style={styles.settingRow}>
          <ThemedText>Schimbare tratament</ThemedText>
          <Switch
            value={notifPrefs.treatmentChangesEnabled}
            onValueChange={(v) => {
              (async () => {
                const ok = await onEnableNotifications();
                if (!ok) return;
                const next = { ...notifPrefs, treatmentChangesEnabled: v };
                setNotifPrefs(next);
                await setNotificationPrefs(next);
              })();
            }}
          />
        </View>

        <View style={styles.settingRow}>
          <ThemedText>Mementouri pentru dozele din plan</ThemedText>
          <Switch
            value={notifPrefs.treatmentRemindersEnabled}
            onValueChange={(v) => {
              (async () => {
                const ok = await onEnableNotifications();
                if (!ok) return;
                const next = { ...notifPrefs, treatmentRemindersEnabled: v };
                setNotifPrefs(next);
                await setNotificationPrefs(next);
                // Resync immediately so user sees effect right away.
                void syncTreatmentDoseReminders({
                  planId: activePlan?.id ?? null,
                  planTitle: activePlan?.title,
                  items: planItems,
                });
              })();
            }}
          />
        </View>

        <ThemedText style={{ opacity: 0.7, marginTop: 6 }}>
          Ora memento dimineața:{" "}
          {String(notifPrefs.morningHour).padStart(2, "0")}:
          {String(notifPrefs.morningMinute).padStart(2, "0")}
        </ThemedText>

        {Platform.OS === "web" ? (
          <View style={{ marginTop: 10 }}>
            <ThemedText style={styles.label}>Schimbă ora (HH:mm)</ThemedText>
            <TextInput
              value={webMorningText}
              onChangeText={setWebMorningText}
              placeholder="08:00"
              placeholderTextColor="rgba(127,127,127,0.7)"
              style={[
                styles.input,
                {
                  color: Colors[colorScheme].text,
                  borderColor: "rgba(127,127,127,0.25)",
                },
              ]}
              onBlur={() => {
                const m = /^(\d{1,2}):(\d{2})$/.exec(webMorningText.trim());
                if (!m) {
                  setWebMorningText(
                    `${String(notifPrefs.morningHour).padStart(2, "0")}:${String(notifPrefs.morningMinute).padStart(2, "0")}`,
                  );
                  return;
                }
                const hh = Math.min(23, Math.max(0, Number(m[1])));
                const mm = Math.min(59, Math.max(0, Number(m[2])));
                void saveMorningTime(hh, mm);
              }}
            />
          </View>
        ) : (
          <>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => setShowMorningPicker(true)}
              style={[
                styles.secondaryButton,
                { borderColor: tint, marginTop: 10 },
              ]}
            >
              <ThemedText style={[styles.secondaryButtonText, { color: tint }]}>
                Schimbă ora memento
              </ThemedText>
            </TouchableOpacity>

            {showMorningPicker ? (
              <DateTimePicker
                mode="time"
                value={(() => {
                  const d = new Date();
                  d.setHours(notifPrefs.morningHour);
                  d.setMinutes(notifPrefs.morningMinute);
                  d.setSeconds(0);
                  d.setMilliseconds(0);
                  return d;
                })()}
                onChange={(event, date) => {
                  // Android: dismissed fires with undefined date
                  setShowMorningPicker(false);
                  if (!date) return;
                  void saveMorningTime(date.getHours(), date.getMinutes());
                }}
              />
            ) : null}
          </>
        )}
      </ThemedView>

      <ThemedView style={styles.card}>
        <ThemedText type="subtitle">Unități</ThemedText>
        <View style={styles.settingRow}>
          <ThemedText>Folosește mmol/L</ThemedText>
          <Switch value={isMmol} onValueChange={onToggleUnits} />
        </View>
        <ThemedText style={{ opacity: 0.75 }}>
          Unitate curentă: {unit}
        </ThemedText>
      </ThemedView>

      <ThemedView style={styles.card}>
        <ThemedText type="subtitle">Legal</ThemedText>
        <ThemedText style={{ opacity: 0.8 }}>
          Politici și disclaimer (șabloane de personalizat).
        </ThemedText>
        <TouchableOpacity
          accessibilityRole="link"
          onPress={() => router.push("/privacy")}
          style={[styles.secondaryButton, { borderColor: tint }]}
        >
          <ThemedText style={[styles.secondaryButtonText, { color: tint }]}>
            Politica de confidențialitate
          </ThemedText>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="link"
          onPress={() => router.push("/terms")}
          style={[styles.secondaryButton, { borderColor: tint }]}
        >
          <ThemedText style={[styles.secondaryButtonText, { color: tint }]}>
            Termeni și condiții
          </ThemedText>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="link"
          onPress={() => router.push("/medical-disclaimer")}
          style={[styles.secondaryButton, { borderColor: tint }]}
        >
          <ThemedText style={[styles.secondaryButtonText, { color: tint }]}>
            Disclaimer medical
          </ThemedText>
        </TouchableOpacity>
      </ThemedView>

      <ThemedView style={styles.card}>
        <ThemedText type="subtitle">Exportă datele mele (GDPR)</ThemedText>
        <ThemedText style={{ opacity: 0.8 }}>
          Generează un PDF cu toate datele tale: profil, glucoză, mese, analize,
          tratament, planuri, consimțământ. Mesajele din chat nu sunt incluse.
          Poți salva sau partaja fișierul.
        </ThemedText>
        <TouchableOpacity
          accessibilityRole="button"
          disabled={exportBusy || !user?.id}
          onPress={async () => {
            if (!user?.id) return;
            setExportBusy(true);
            setErrorText(null);
            try {
              const data = await exportAPI.exportUserData(user.id);
              const html = exportedDataToHtml(data);
              if (Platform.OS === "web") {
                const w = window.open("", "_blank");
                if (w) {
                  w.document.write(html);
                  w.document.close();
                  toastSuccess(
                    "Deschide fereastra și folosește Imprimare → Salvează ca PDF.",
                  );
                } else {
                  if (!Print?.printToFileAsync) {
                    toastError("Modulul PDF nu este disponibil în acest build.");
                    return;
                  }
                  await Print.printToFileAsync({ html });
                  toastSuccess(
                    "Folosește dialogul de imprimare și alege „Salvează ca PDF”.",
                  );
                }
              } else {
                if (!Print?.printToFileAsync) {
                  toastError("Modulul PDF nu este disponibil în acest build.");
                  return;
                }
                const { uri } = await Print.printToFileAsync({
                  html,
                  baseUrl: undefined,
                });
                const filename = `export-date-${user.id.slice(0, 8)}-${new Date().toISOString().slice(0, 10)}.pdf`;
                const destUri = `${FileSystem.cacheDirectory}${filename}`;
                let shareUri = uri;
                try {
                  await FileSystem.copyAsync({ from: uri, to: destUri });
                  shareUri = destUri;
                } catch {
                  shareUri = uri;
                }
                const canShare = await Sharing?.isAvailableAsync?.();
                if (canShare) {
                  await Sharing!.shareAsync(shareUri, {
                    mimeType: "application/pdf",
                    dialogTitle: "Export date personale (PDF)",
                  });
                  toastSuccess("PDF generat. Poți salva sau partaja fișierul.");
                } else {
                  await Share.share({
                    url: shareUri,
                    message: "Export date personale (GDPR) – Glucontrol",
                    title: "Export date PDF",
                  });
                  toastSuccess("PDF generat.");
                }
              }
            } catch (e) {
              const msg = e instanceof Error ? e.message : "Eroare la export";
              setErrorText(msg);
              toastError(msg);
            } finally {
              setExportBusy(false);
            }
          }}
          style={[
            styles.secondaryButton,
            { borderColor: tint, opacity: exportBusy || !user?.id ? 0.6 : 1 },
          ]}
        >
          <ThemedText style={[styles.secondaryButtonText, { color: tint }]}>
            {exportBusy ? "Se generează PDF…" : "Exportă datele mele (PDF)"}
          </ThemedText>
        </TouchableOpacity>
      </ThemedView>

      <ThemedView style={styles.card}>
        <ThemedText type="subtitle">Cont</ThemedText>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={async () => {
            await signOut();
            router.replace("/(auth)/login");
          }}
          style={[styles.primaryButton, { backgroundColor: "#ef4444" }]}
        >
          <ThemedText style={styles.primaryButtonText}>Deconectare</ThemedText>
        </TouchableOpacity>
      </ThemedView>

      <ThemedView style={styles.card}>
        <ThemedText type="subtitle">Zonă periculoasă</ThemedText>
        <ThemedText style={{ opacity: 0.8 }}>
          Șterge permanent contul și toate datele asociate.
        </ThemedText>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => setDeleteDrawer(true)}
          style={[styles.primaryButton, { backgroundColor: "#b91c1c" }]}
        >
          <ThemedText style={styles.primaryButtonText}>
            Șterge contul
          </ThemedText>
        </TouchableOpacity>
      </ThemedView>

      <DetailDrawer
        open={passwordDrawer}
        title="Schimbă parola"
        onClose={() => {
          setPasswordDrawer(false);
          setNewPassword("");
          setConfirmPassword("");
        }}
      >
        <ThemedText style={styles.label}>Parolă nouă</ThemedText>
        <TextInput
          value={newPassword}
          onChangeText={setNewPassword}
          secureTextEntry
          placeholder="••••••••"
          placeholderTextColor="rgba(127,127,127,0.7)"
          style={[
            styles.input,
            {
              color: Colors[colorScheme].text,
              borderColor: "rgba(127,127,127,0.25)",
            },
          ]}
        />
        <ThemedText style={styles.label}>Confirmă parola</ThemedText>
        <TextInput
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          secureTextEntry
          placeholder="••••••••"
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
          disabled={busyPassword}
          onPress={() => {
            (async () => {
              setErrorText(null);
              if (!newPassword || !confirmPassword) {
                setErrorText(
                  "Te rugăm să completezi toate câmpurile de parolă",
                );
                return;
              }
              if (newPassword !== confirmPassword) {
                setErrorText("Parolele noi nu se potrivesc");
                return;
              }
              if (newPassword.length < 6) {
                setErrorText("Parola trebuie să aibă cel puțin 6 caractere");
                return;
              }
              setBusyPassword(true);
              try {
                await updatePassword(newPassword);
                toastSuccess("Parola a fost schimbată.");
                setPasswordDrawer(false);
                setNewPassword("");
                setConfirmPassword("");
              } catch (e) {
                const msg =
                  e instanceof Error
                    ? e.message
                    : "Eroare la schimbarea parolei";
                setErrorText(msg);
                toastError(msg);
              } finally {
                setBusyPassword(false);
              }
            })();
          }}
          style={[
            styles.primaryButton,
            { backgroundColor: tint, opacity: busyPassword ? 0.6 : 1 },
          ]}
        >
          <ThemedText style={styles.primaryButtonText}>
            {busyPassword ? "Se actualizează..." : "Salvează parola"}
          </ThemedText>
        </TouchableOpacity>
      </DetailDrawer>

      <DetailDrawer
        open={withdrawConfirmDrawer}
        title="Retrage consimțământul"
        onClose={() => setWithdrawConfirmDrawer(false)}
        backdropColorDark="rgba(185, 28, 28, 0.35)"
        backdropColorLight="rgba(185, 28, 28, 0.15)"
      >
        <ThemedText style={{ opacity: 0.9 }}>
          După retragere nu vom mai procesa date noi de sănătate. Înregistrările
          existente pot rămâne în baza de date dar blocate (fără procesare
          activă). Poți acorda din nou consimțământul din ecranul „Termeni &
          Politici” la următoarea autentificare.
        </ThemedText>
        <TouchableOpacity
          accessibilityRole="button"
          disabled={withdrawBusy}
          onPress={async () => {
            if (!user?.id) return;
            setWithdrawBusy(true);
            setErrorText(null);
            try {
              await consentAPI.withdrawConsent(user.id, "health_data");
              await refreshHealthConsent();
              await loadConsents();
              setWithdrawConfirmDrawer(false);
              toastSuccess("Consimțământ retras.");
            } catch (e) {
              const msg =
                e instanceof Error ? e.message : "Eroare la retragere";
              setErrorText(msg);
              toastError(msg);
            } finally {
              setWithdrawBusy(false);
            }
          }}
          style={[
            styles.primaryButton,
            { backgroundColor: "#b91c1c", opacity: withdrawBusy ? 0.6 : 1 },
          ]}
        >
          <ThemedText style={styles.primaryButtonText}>
            {withdrawBusy ? "Se procesează…" : "Retrage consimțământul"}
          </ThemedText>
        </TouchableOpacity>
      </DetailDrawer>

      <DetailDrawer
        open={deleteDrawer}
        title="Șterge contul"
        onClose={() => {
          setDeleteDrawer(false);
          setDeleteConfirm("");
        }}
        backdropColorDark="rgba(185, 28, 28, 0.55)"
        backdropColorLight="rgba(185, 28, 28, 0.20)"
      >
        <ThemedText style={{ opacity: 0.85 }}>
          Această acțiune nu poate fi anulată. Tastează{" "}
          <ThemedText type="defaultSemiBold">DELETE</ThemedText> pentru
          confirmare.
        </ThemedText>
        <TextInput
          value={deleteConfirm}
          onChangeText={setDeleteConfirm}
          placeholder="DELETE"
          placeholderTextColor="rgba(127,127,127,0.7)"
          autoCapitalize="characters"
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
          disabled={busyDelete || deleteConfirm !== "DELETE"}
          onPress={() => {
            (async () => {
              setErrorText(null);
              setBusyDelete(true);
              try {
                await deleteAccount("DELETE");
                toastSuccess("Cont șters.");
                setDeleteDrawer(false);
                router.replace("/(auth)/login");
              } catch (e) {
                const msg =
                  e instanceof Error ? e.message : "Eroare la ștergere";
                setErrorText(msg);
                toastError(msg);
              } finally {
                setBusyDelete(false);
                setDeleteConfirm("");
              }
            })();
          }}
          style={[
            styles.primaryButton,
            {
              backgroundColor: "#b91c1c",
              opacity: busyDelete || deleteConfirm !== "DELETE" ? 0.5 : 1,
            },
          ]}
        >
          <ThemedText style={styles.primaryButtonText}>
            {busyDelete ? "Se șterge..." : "Confirmă ștergerea"}
          </ThemedText>
        </TouchableOpacity>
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
  settingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
  },
  primaryButton: {
    paddingVertical: 16,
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
});
