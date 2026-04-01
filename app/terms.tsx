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
const CONTACT_PLACEHOLDER = "legal@glucocontrol.ro";

export default function TermsScreen() {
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
        <ThemedText type="title">Termeni și condiții</ThemedText>
      </View>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <ThemedText style={styles.paragraph}>
          Acești termeni sunt un șablon. Proprietarul aplicației trebuie să îi
          adapteze și să îi verifice din punct de vedere legal.
        </ThemedText>

        <ThemedText type="subtitle">1. Acceptarea termenilor</ThemedText>
        <ThemedText style={styles.paragraph}>
          Utilizarea aplicației implică acceptarea acestor termeni și a
          politicii de confidențialitate. Dacă nu accepți, nu utiliza aplicația.
        </ThemedText>

        <ThemedText type="subtitle">2. Serviciul</ThemedText>
        <ThemedText style={styles.paragraph}>
          Aplicația oferă instrumente de monitorizare (glucoză, mese, analize,
          jurnale de tratament) și opțiuni de partajare cu echipa de îngrijire.
          Nu oferim sfat medical; pentru decizii medicale contactează
          întotdeauna un medic. În caz de urgență, contactează serviciile de
          urgență.
        </ThemedText>

        <ThemedText type="subtitle">3. Cont și securitate</ThemedText>
        <ThemedText style={styles.paragraph}>
          Ești responsabil pentru confidențialitatea parolei și a
          dispozitivului. Datele sunt protejate prin autentificare și politici
          la nivel de date (doar tu ai acces la propriile înregistrări).
        </ThemedText>

        <ThemedText type="subtitle">4. Acceptarea politicilor</ThemedText>
        <ThemedText style={styles.paragraph}>
          La înregistrare sau la prima utilizare a funcțiilor de sănătate,
          trebuie să accepți în mod explicit procesarea datelor de sănătate și
          termenii. Consimțământul este înregistrat cu data și versiunea
          politicii.
        </ThemedText>

        <ThemedText type="subtitle">5. Modificări</ThemedText>
        <ThemedText style={styles.paragraph}>
          Ne rezervăm dreptul de a actualiza termenii. Utilizarea continuată
          după publicarea modificărilor constituie acceptare. Pentru modificări
          semnificative, vom încerca să te informăm (email sau notificare în
          aplicație).
        </ThemedText>

        <ThemedText type="subtitle">6. Contact</ThemedText>
        <ThemedText style={styles.paragraph}>
          Întrebări legale sau despre termeni:{" "}
          <ThemedText type="defaultSemiBold">{CONTACT_PLACEHOLDER}</ThemedText>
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
