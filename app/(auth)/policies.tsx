import { router } from "expo-router";
import React, { useMemo, useState } from "react";
import {
    KeyboardAvoidingView,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { Colors } from "@/constants/theme";
import { useAuth } from "@/contexts/auth";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { consentAPI } from "@/lib/api";
import { toastError, toastSuccess } from "@/utils/toast";

export default function PoliciesScreen() {
  const { user, role, updateProfile, signOut, refreshHealthConsent } =
    useAuth();
  const colorScheme = useColorScheme() ?? "light";
  const tint = Colors[colorScheme].tint;
  const insets = useSafeAreaInsets();

  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acceptedHealthConsent, setAcceptedHealthConsent] = useState(false);
  const [busy, setBusy] = useState(false);

  const canContinue = useMemo(
    () => acceptedTerms && acceptedHealthConsent && !busy,
    [acceptedTerms, acceptedHealthConsent, busy],
  );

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
          <ThemedText type="title">Termeni & Politici</ThemedText>
          <ThemedText style={{ opacity: 0.8 }}>
            Te rugăm să citești și să accepți pentru a continua.
          </ThemedText>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={{ paddingBottom: 140 }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.card}>
            <ThemedText type="subtitle">Termeni de utilizare</ThemedText>
            <ThemedText style={{ opacity: 0.85 }}>
              Glucontrol este o aplicație de monitorizare. Nu înlocuiește sfatul
              medicului. În caz de urgență, contactează serviciile medicale.
            </ThemedText>

            <View style={{ height: 10 }} />
            <ThemedText type="subtitle">
              Politica de confidențialitate
            </ThemedText>
            <ThemedText style={{ opacity: 0.85 }}>
              Datele tale sunt stocate în contul tău și sunt partajate doar cu
              specialiștii pe care îi conectezi prin cod de invitație. Poți
              șterge conexiunile oricând din „Echipa medicală”.
            </ThemedText>

            <View style={{ height: 10 }} />
            <ThemedText style={{ opacity: 0.75 }}>
              Contact: {user?.email ?? "—"} · Versiune politici: v1
            </ThemedText>

            <Pressable
              accessibilityRole="checkbox"
              onPress={() => setAcceptedHealthConsent((v) => !v)}
              style={({ pressed }) => [
                styles.checkboxRow,
                {
                  borderColor: "rgba(127,127,127,0.25)",
                  backgroundColor: pressed
                    ? colorScheme === "dark"
                      ? "rgba(127,127,127,0.14)"
                      : "rgba(127,127,127,0.10)"
                    : colorScheme === "dark"
                      ? "rgba(127,127,127,0.10)"
                      : "rgba(127,127,127,0.06)",
                },
              ]}
            >
              <View
                style={[
                  styles.checkbox,
                  {
                    borderColor: tint,
                    backgroundColor: acceptedHealthConsent
                      ? tint
                      : "transparent",
                  },
                ]}
              />
              <ThemedText style={{ flex: 1, fontWeight: "700" }}>
                Consimț în mod explicit la procesarea datelor mele de sănătate
                (glucoză, mese, analize, tratament) în scopul serviciilor
                aplicației.
              </ThemedText>
            </Pressable>

            <Pressable
              accessibilityRole="checkbox"
              onPress={() => setAcceptedTerms((v) => !v)}
              style={({ pressed }) => [
                styles.checkboxRow,
                {
                  borderColor: "rgba(127,127,127,0.25)",
                  backgroundColor: pressed
                    ? colorScheme === "dark"
                      ? "rgba(127,127,127,0.14)"
                      : "rgba(127,127,127,0.10)"
                    : colorScheme === "dark"
                      ? "rgba(127,127,127,0.10)"
                      : "rgba(127,127,127,0.06)",
                },
              ]}
            >
              <View
                style={[
                  styles.checkbox,
                  {
                    borderColor: tint,
                    backgroundColor: acceptedTerms ? tint : "transparent",
                  },
                ]}
              />
              <ThemedText style={{ flex: 1, fontWeight: "700" }}>
                Am citit și accept Termenii și condițiile și Politica de
                confidențialitate.
              </ThemedText>
            </Pressable>
          </View>
        </ScrollView>

        <View
          style={[
            styles.footer,
            {
              paddingBottom: insets.bottom + 16,
              borderTopColor: "rgba(127,127,127,0.18)",
              backgroundColor: Colors[colorScheme].background,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => {
              // Non-interactive fallback: if user refuses, sign out.
              (async () => {
                try {
                  setBusy(true);
                  await signOut();
                  router.replace("/(auth)/login");
                } catch {
                  // ignore
                } finally {
                  setBusy(false);
                }
              })();
            }}
            style={({ pressed }) => [
              styles.secondaryButton,
              { borderColor: tint, opacity: busy ? 0.6 : pressed ? 0.85 : 1 },
            ]}
          >
            <ThemedText style={[styles.secondaryButtonText, { color: tint }]}>
              Nu accept
            </ThemedText>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            disabled={!canContinue || role !== "patient"}
            onPress={() => {
              (async () => {
                if (!user || role !== "patient") {
                  toastError("Trebuie să fii autentificat ca pacient.");
                  return;
                }
                setBusy(true);
                try {
                  await consentAPI.grantHealthDataConsent(user.id);
                  await consentAPI.grantTermsConsent(user.id);
                  await updateProfile({
                    policies_accepted: true,
                    policies_accepted_at: new Date().toISOString(),
                  });
                  await refreshHealthConsent();
                  toastSuccess("Mulțumim! Poți continua.");
                  router.replace("/");
                } catch (e: any) {
                  toastError(e?.message || "Nu am putut salva acceptul.");
                } finally {
                  setBusy(false);
                }
              })();
            }}
            style={[
              styles.primaryButton,
              {
                backgroundColor: tint,
                opacity: canContinue && role === "patient" ? 1 : 0.5,
              },
            ]}
          >
            <ThemedText style={styles.primaryButtonText}>
              {busy ? "Se salvează…" : "Continuă"}
            </ThemedText>
          </Pressable>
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
  checkboxRow: {
    marginTop: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
  },
  footer: {
    position: "absolute",
    left: 12,
    right: 12,
    bottom: 0,
    flexDirection: "row",
    gap: 10,
    paddingTop: 12,
    paddingBottom: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    minHeight: 72,
    alignItems: "stretch",
  },
  primaryButton: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 48,
  },
  primaryButtonText: {
    color: "white",
    fontWeight: "800",
  },
  secondaryButton: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    minHeight: 48,
  },
  secondaryButtonText: {
    fontWeight: "800",
  },
});
