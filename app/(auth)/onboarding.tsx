import DateTimePicker from "@react-native-community/datetimepicker";
import { format } from "date-fns";
import React, { useEffect, useMemo, useState } from "react";
import {
    KeyboardAvoidingView,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";

const NativeDateTimePicker = Platform.OS === "web" ? null : DateTimePicker;

import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { Colors } from "@/constants/theme";
import { useAuth } from "@/contexts/auth";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useAppStore } from "@/store/app-store";

const DIABETES_TYPES = ["prediabetes", "type1", "type2"] as const;

export default function OnboardingScreen() {
  const { user, role, updateProfile } = useAuth();
  const {
    updateProfile: updateLocalProfile,
    glucoseTargets,
    setGlucoseTargets,
    unit,
    setUnit,
  } = useAppStore();
  const colorScheme = useColorScheme() ?? "light";
  const tint = Colors[colorScheme].tint;
  const insets = useSafeAreaInsets();

  const meta = (user?.user_metadata as any) ?? {};
  const params = useLocalSearchParams<{ fullName?: string; email?: string }>();

  const [fullName, setFullName] = useState<string>(meta.full_name ?? "");
  const [email, setEmail] = useState<string>(user?.email ?? "");
  const [diabetesType, setDiabetesType] = useState<string>(
    meta.diabetes_type ?? "type2",
  );
  const [dateOfBirth, setDateOfBirth] = useState<string>(
    meta.date_of_birth ?? "",
  );
  const [weight, setWeight] = useState<string>(meta.weight ?? "");
  const [glucoseMin, setGlucoseMin] = useState<string>(
    meta.glucose_min ?? String(glucoseTargets.glucoseMinMgDl),
  );
  const [glucoseMax, setGlucoseMax] = useState<string>(
    meta.glucose_max ?? String(glucoseTargets.glucoseMaxMgDl),
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [showDobPicker, setShowDobPicker] = useState(false);
  const [dobDatePart, setDobDatePart] = useState<Date | null>(null);

  // Prefill from Register (route params) and/or from Supabase user once it becomes available.
  // Important: state initializers run only once, so we need to sync when `user` arrives later.
  useEffect(() => {
    const nextName =
      (typeof params.fullName === "string" && params.fullName.trim()) ||
      meta.full_name ||
      "";
    const nextEmail =
      (typeof params.email === "string" && params.email.trim()) ||
      user?.email ||
      "";

    if (nextName && (!fullName || fullName.trim().length === 0))
      setFullName(nextName);
    if (nextEmail && (!email || email.trim().length === 0)) setEmail(nextEmail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.fullName, params.email, user?.email, meta.full_name]);

  const validationError = useMemo(() => {
    if (role !== "patient") return "Acest cont nu este de pacient.";
    if (step === 1) {
      if (fullName.trim().length < 2)
        return "Te rugăm să introduci numele complet.";
      if (!email.trim()) return "Te rugăm să introduci email-ul.";
      return null;
    }
    if (step === 2) {
      if (!DIABETES_TYPES.includes(diabetesType as any))
        return "Selectează tipul diabetului.";
      if (unit !== "mg/dL" && unit !== "mmol/L") return "Selectează unitățile.";
      return null;
    }
    if (step === 3) {
      const dob = new Date(dateOfBirth);
      const now = new Date();
      const a =
        typeof dateOfBirth === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth.trim()) &&
        Number.isFinite(dob.getTime()) &&
        dob.getTime() <= now.getTime()
          ? now.getFullYear() -
            dob.getFullYear() -
            (now.getMonth() < dob.getMonth() ||
            (now.getMonth() === dob.getMonth() && now.getDate() < dob.getDate())
              ? 1
              : 0)
          : NaN;
      const w = Number(weight.replace(",", "."));
      if (!Number.isFinite(a) || a < 1 || a > 120)
        return "Data nașterii trebuie să rezulte într-o vârstă între 1 și 120.";
      if (!Number.isFinite(w) || w < 1 || w > 500)
        return "Greutatea trebuie să fie între 1 și 500 kg.";
      return null;
    }
    const min = Number(glucoseMin);
    const max = Number(glucoseMax);
    if (!Number.isFinite(min) || min <= 0)
      return "Ținta minimă trebuie să fie un număr valid.";
    if (!Number.isFinite(max) || max <= 0)
      return "Ținta maximă trebuie să fie un număr valid.";
    if (max <= min)
      return "Ținta maximă trebuie să fie mai mare decât minimul.";
    return null;
  }, [
    role,
    step,
    fullName,
    email,
    diabetesType,
    unit,
    dateOfBirth,
    weight,
    glucoseMin,
    glucoseMax,
  ]);

  const canContinue = !busy && !validationError;
  const stepTitle =
    step === 1
      ? "Date de bază"
      : step === 2
        ? "Tip diabet & unități"
        : step === 3
          ? "Data nașterii & greutate"
          : "Ținte glucoză";

  return (
    <View
      style={[
        styles.screen,
        {
          backgroundColor: Colors[colorScheme].background,
          paddingTop: insets.top + 16,
        },
      ]}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.container}
      >
        <View style={styles.header}>
          <ThemedText type="title">Configurare cont</ThemedText>
          <ThemedText style={{ opacity: 0.8 }}>
            Pasul {step} din 4 · {stepTitle}
          </ThemedText>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={{ paddingBottom: 120 }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.card}>
            {/* Progress */}
            <View style={styles.progressRow}>
              {[1, 2, 3, 4].map((i) => {
                const active = i <= step;
                return (
                  <View
                    key={i}
                    style={[
                      styles.progressDot,
                      {
                        backgroundColor: active
                          ? tint
                          : "rgba(127,127,127,0.25)",
                        borderColor: tint,
                      },
                    ]}
                  />
                );
              })}
            </View>

            {error ? (
              <View style={styles.errorBox}>
                <ThemedText style={{ color: "#ef4444", fontWeight: "800" }}>
                  {error}
                </ThemedText>
              </View>
            ) : null}

            {step === 1 ? (
              <>
                <ThemedText type="subtitle">Date de bază</ThemedText>
                <ThemedText style={{ opacity: 0.75 }}>
                  Le poți modifica oricând din Setări.
                </ThemedText>

                <ThemedText style={styles.label}>Nume complet</ThemedText>
                <TextInput
                  value={fullName}
                  onChangeText={setFullName}
                  placeholder="Nume Prenume"
                  placeholderTextColor="rgba(127,127,127,0.7)"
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
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder="email@exemplu.ro"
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
            ) : null}

            {step === 2 ? (
              <>
                <ThemedText type="subtitle">Tip diabet</ThemedText>
                <View style={styles.pills}>
                  {DIABETES_TYPES.map((t) => {
                    const active = t === diabetesType;
                    const label =
                      t === "prediabetes"
                        ? "Prediabet"
                        : t === "type1"
                          ? "Tip 1"
                          : "Tip 2";
                    return (
                      <Pressable
                        key={t}
                        accessibilityRole="button"
                        onPress={() => setDiabetesType(t)}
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
                            fontWeight: "800",
                          }}
                        >
                          {label}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </View>

                <ThemedText type="subtitle">Unități</ThemedText>
                <ThemedText style={{ opacity: 0.75 }}>
                  Poți schimba oricând din Setări.
                </ThemedText>
                <View style={styles.pills}>
                  {[
                    { k: "mg/dL" as const, label: "mg/dL" },
                    { k: "mmol/L" as const, label: "mmol/L" },
                  ].map((opt) => {
                    const active = unit === opt.k;
                    return (
                      <Pressable
                        key={opt.k}
                        accessibilityRole="button"
                        onPress={() => setUnit(opt.k)}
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
                            fontWeight: "800",
                          }}
                        >
                          {opt.label}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </View>
              </>
            ) : null}

            {step === 3 ? (
              <>
                <ThemedText type="subtitle">
                  Data nașterii & greutate
                </ThemedText>
                <ThemedText style={{ opacity: 0.75 }}>
                  Ajută la personalizarea recomandărilor.
                </ThemedText>

                <View style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <ThemedText style={styles.label}>Data nașterii</ThemedText>
                    {Platform.OS === "web" || !NativeDateTimePicker ? (
                      <TextInput
                        value={dateOfBirth}
                        onChangeText={setDateOfBirth}
                        autoCapitalize="none"
                        placeholder="YYYY-MM-DD"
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
                              dateOfBirth.trim() &&
                              /^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth.trim())
                                ? new Date(dateOfBirth.trim())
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
                              color: dateOfBirth
                                ? Colors[colorScheme].text
                                : "rgba(127,127,127,0.7)",
                            }}
                          >
                            {dateOfBirth.trim() ? dateOfBirth : "Alege data"}
                          </ThemedText>
                        </TouchableOpacity>
                        {showDobPicker &&
                          dobDatePart &&
                          NativeDateTimePicker && (
                            <NativeDateTimePicker
                              value={dobDatePart}
                              mode="date"
                              display={
                                Platform.OS === "ios" ? "spinner" : "default"
                              }
                              maximumDate={new Date()}
                              onChange={(_, selected) => {
                                if (Platform.OS === "android")
                                  setShowDobPicker(false);
                                if (selected) {
                                  setDobDatePart(selected);
                                  setDateOfBirth(
                                    format(selected, "yyyy-MM-dd"),
                                  );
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
                              style={[
                                styles.secondaryButtonText,
                                { color: tint },
                              ]}
                            >
                              OK
                            </ThemedText>
                          </TouchableOpacity>
                        )}
                      </>
                    )}
                    {(() => {
                      const dob = new Date(dateOfBirth);
                      const now = new Date();
                      const ok =
                        typeof dateOfBirth === "string" &&
                        /^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth.trim()) &&
                        Number.isFinite(dob.getTime()) &&
                        dob.getTime() <= now.getTime();
                      if (!ok) return null;
                      const ageYears =
                        now.getFullYear() -
                        dob.getFullYear() -
                        (now.getMonth() < dob.getMonth() ||
                        (now.getMonth() === dob.getMonth() &&
                          now.getDate() < dob.getDate())
                          ? 1
                          : 0);
                      if (!Number.isFinite(ageYears)) return null;
                      return (
                        <ThemedText style={{ opacity: 0.7 }}>
                          Vârstă: {ageYears} ani
                        </ThemedText>
                      );
                    })()}
                  </View>
                  <View style={{ flex: 1 }}>
                    <ThemedText style={styles.label}>Greutate (kg)</ThemedText>
                    <TextInput
                      value={weight}
                      onChangeText={setWeight}
                      keyboardType="decimal-pad"
                      placeholder="ex: 72"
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
              </>
            ) : null}

            {step === 4 ? (
              <>
                <ThemedText type="subtitle">Ținte glucoză (mg/dL)</ThemedText>
                <ThemedText style={{ opacity: 0.75 }}>
                  Folosite pentru „În interval / Scăzut / Ridicat” și pentru
                  banda din grafic.
                </ThemedText>
                <View style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <ThemedText style={styles.label}>Minim</ThemedText>
                    <TextInput
                      value={glucoseMin}
                      onChangeText={setGlucoseMin}
                      keyboardType="number-pad"
                      placeholder="70"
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
                    <ThemedText style={styles.label}>Maxim</ThemedText>
                    <TextInput
                      value={glucoseMax}
                      onChangeText={setGlucoseMax}
                      keyboardType="number-pad"
                      placeholder="180"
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
              </>
            ) : null}
          </View>
        </ScrollView>

        <View
          style={[
            styles.footer,
            {
              paddingBottom: Math.max(insets.bottom, 10),
              borderTopColor: "rgba(127,127,127,0.18)",
            },
          ]}
        >
          <View style={styles.footerRow}>
            <Pressable
              accessibilityRole="button"
              disabled={busy || step === 1}
              onPress={() => {
                setError(null);
                setStep((s) => (s > 1 ? ((s - 1) as any) : s));
              }}
              style={[
                styles.secondaryButton,
                { borderColor: tint, opacity: busy || step === 1 ? 0.5 : 1 },
              ]}
            >
              <ThemedText style={[styles.secondaryButtonText, { color: tint }]}>
                Înapoi
              </ThemedText>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              disabled={!canContinue}
              onPress={async () => {
                setError(null);
                if (validationError) {
                  setError(validationError);
                  return;
                }

                if (step < 4) {
                  setStep((s) => (s + 1) as any);
                  return;
                }

                // Final save
                setBusy(true);
                try {
                  const dob = new Date(dateOfBirth);
                  const now = new Date();
                  const ageYears =
                    typeof dateOfBirth === "string" &&
                    /^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth.trim()) &&
                    Number.isFinite(dob.getTime()) &&
                    dob.getTime() <= now.getTime()
                      ? now.getFullYear() -
                        dob.getFullYear() -
                        (now.getMonth() < dob.getMonth() ||
                        (now.getMonth() === dob.getMonth() &&
                          now.getDate() < dob.getDate())
                          ? 1
                          : 0)
                      : NaN;

                  await updateProfile({
                    email,
                    full_name: fullName.trim(),
                    diabetes_type: diabetesType,
                    date_of_birth: dateOfBirth,
                    age: Number.isFinite(ageYears) ? String(ageYears) : "",
                    weight,
                    glucose_min: glucoseMin,
                    glucose_max: glucoseMax,
                    onboarding_completed: true,
                  });

                  updateLocalProfile({
                    fullName: fullName.trim(),
                    email: email.trim(),
                    diabetesType: diabetesType as any,
                    age: Number.isFinite(ageYears) ? ageYears : undefined,
                    weightKg: Number.isFinite(Number(weight.replace(",", ".")))
                      ? Number(weight.replace(",", "."))
                      : undefined,
                  });
                  const min = Number(glucoseMin);
                  const max = Number(glucoseMax);
                  if (Number.isFinite(min) && Number.isFinite(max)) {
                    setGlucoseTargets({
                      glucoseMinMgDl: min,
                      glucoseMaxMgDl: max,
                    });
                  }

                  // Next step: Terms & Policies (shown once).
                  router.replace("/(auth)/policies");
                } catch (e) {
                  setError(
                    e instanceof Error ? e.message : "Eroare la salvare",
                  );
                } finally {
                  setBusy(false);
                }
              }}
              style={[
                styles.primaryButton,
                { backgroundColor: tint, opacity: !canContinue ? 0.5 : 1 },
              ]}
            >
              <ThemedText style={styles.primaryButtonText}>
                {busy
                  ? "Se salvează..."
                  : step === 4
                    ? "Finalizează"
                    : "Continuă"}
              </ThemedText>
            </Pressable>
          </View>

          <ThemedText style={{ opacity: 0.7, textAlign: "center" }}>
            Toate câmpurile sunt obligatorii.
          </ThemedText>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 12 },
  container: { flex: 1 },
  header: { paddingTop: 4, paddingBottom: 10, gap: 6 },
  scroll: { flex: 1 },
  card: {
    marginTop: 12,
    borderRadius: 16,
    padding: 18,
    gap: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(127,127,127,0.25)",
  },
  progressRow: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
    paddingBottom: 6,
  },
  progressDot: {
    width: 14,
    height: 14,
    borderRadius: 999,
    borderWidth: 2,
  },
  errorBox: {
    borderRadius: 12,
    padding: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(239,68,68,0.35)",
    backgroundColor: "rgba(239,68,68,0.08)",
  },
  label: { opacity: 0.8 },
  row: { flexDirection: "row", gap: 12 },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    fontSize: 16,
    minHeight: 48,
  },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  pill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 12,
    paddingHorizontal: 14,
    minHeight: 48,
    justifyContent: "center",
  },
  footer: {
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  footerRow: {
    flexDirection: "row",
    gap: 12,
  },
  primaryButton: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: "center",
    minHeight: 48,
    justifyContent: "center",
    flex: 1,
  },
  primaryButtonText: { color: "white", fontWeight: "900" },
  secondaryButton: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: "center",
    borderWidth: 1,
    minHeight: 48,
    justifyContent: "center",
    flex: 1,
  },
  secondaryButtonText: {
    fontWeight: "900",
  },
});
