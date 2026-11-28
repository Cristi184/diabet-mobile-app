import { router } from "expo-router";
import React, { useEffect } from "react";
import { ActivityIndicator, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { Colors } from "@/constants/theme";
import { useAuth } from "@/contexts/auth";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useAppStore } from "@/store/app-store";

export default function Index() {
  const {
    initializing,
    recovery,
    session,
    role,
    isPatientOnboarded,
    isPatientPoliciesAccepted,
    hasHealthDataConsent,
  } = useAuth();
  const { isHydrating } = useAppStore();
  const colorScheme = useColorScheme() ?? "light";
  const tint = Colors[colorScheme].tint;

  useEffect(() => {
    if (initializing) return;
    if (recovery.phase !== "idle") { router.replace("/recover-password"); return; }
    if (session && role === "patient") {
      if (!isPatientOnboarded) router.replace("/(auth)/onboarding");
      else if (!isPatientPoliciesAccepted) router.replace("/(auth)/policies");
      else if (hasHealthDataConsent === false)
        router.replace("/(auth)/policies");
      else if (hasHealthDataConsent === true && !isHydrating)
        router.replace("/(tabs)");
      return;
    }
    router.replace("/(auth)/login");
  }, [
    recovery.phase,
    initializing,
    session,
    role,
    isPatientOnboarded,
    isPatientPoliciesAccepted,
    hasHealthDataConsent,
    isHydrating,
  ]);

  const showLoader =
    initializing ||
    (session &&
      role === "patient" &&
      isPatientOnboarded &&
      isPatientPoliciesAccepted &&
      (hasHealthDataConsent === null ||
        (hasHealthDataConsent === true && isHydrating)));
  if (!showLoader) return null;

  return (
    <View
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        gap: 12,
        backgroundColor: Colors[colorScheme].background,
        padding: 20,
      }}
    >
      <ActivityIndicator size="large" color={tint} />
      <ThemedText style={{ opacity: 0.75, textAlign: "center" }}>
        Se încarcă datele…
      </ThemedText>
    </View>
  );
}
