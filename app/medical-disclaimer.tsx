import { router } from "expo-router";
import React from "react";
import { ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { Colors } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";

const LAST_UPDATED = "2026-02-16";

export default function MedicalDisclaimerScreen() {
  const colorScheme = useColorScheme() ?? "light";
  const insets = useSafeAreaInsets();
  const tint = Colors[colorScheme].tint;

  return (
    <ThemedView style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => router.back()}
          style={styles.backButton}
        >
          <IconSymbol name="chevron.left" size={24} color={tint} />
          <ThemedText style={[styles.backLabel, { color: tint }]}>
            Înapoi
          </ThemedText>
        </TouchableOpacity>
        <ThemedText type="title">Disclaimer medical</ThemedText>
      </View>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <ThemedText style={styles.paragraph}>
          Acest text este un șablon. Proprietarul aplicației trebuie să îl
          adapteze și să îl verifice din punct de vedere legal/medical.
        </ThemedText>

        <ThemedText type="subtitle">Natura aplicației</ThemedText>
        <ThemedText style={styles.paragraph}>
          Aplicația este un instrument de monitorizare și jurnal (glucoză, mese,
          analize, tratament). Nu constituie sfat medical, diagnostic sau
          tratament. Nu înlocuiește consultul medicului sau a altor
          profesioniști de sănătate.
        </ThemedText>

        <ThemedText type="subtitle">Urgențe</ThemedText>
        <ThemedText style={styles.paragraph}>
          În caz de urgență medicală (de exemplu hipoglicemie severă, semne de
          complicații), contactează imediat serviciile de urgență (112 în
          România) sau mergi la cea mai apropiată unitate de urgențe.
        </ThemedText>

        <ThemedText type="subtitle">Decizii de tratament</ThemedText>
        <ThemedText style={styles.paragraph}>
          Dozele de insulină sau alte medicamente nu trebuie modificate doar pe
          baza aplicației. Orice schimbare de tratament trebuie discutată cu
          medicul tău. Informațiile din aplicație (inclusiv sugestii AI, dacă
          există) sunt doar orientative.
        </ThemedText>

        <ThemedText type="subtitle">Precizie date</ThemedText>
        <ThemedText style={styles.paragraph}>
          Ne străduim să afișăm corect datele introduse, dar nu garantăm
          inexistența erorilor tehnice. Pentru decizii importante, verifică
          valorile cu dispozitivele și documentele tale medicale.
        </ThemedText>

        <ThemedText style={styles.muted}>
          Ultima actualizare: {LAST_UPDATED}.
        </ThemedText>
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(127,127,127,0.25)",
  },
  backButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 8,
    minHeight: 44,
  },
  backLabel: {
    fontWeight: "600",
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  paragraph: {
    opacity: 0.9,
    marginBottom: 12,
  },
  muted: {
    opacity: 0.7,
    marginTop: 16,
    fontSize: 13,
  },
});
