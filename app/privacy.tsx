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
const CONTACT_PLACEHOLDER = "privacy@glucocontrol.ro";

export default function PrivacyScreen() {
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
        <ThemedText type="title">Politica de confidențialitate</ThemedText>
      </View>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <ThemedText style={styles.paragraph}>
          Această politică este un șablon. Proprietarul aplicației trebuie să o
          adapteze și să o verifice din punct de vedere legal înainte de
          publicare.
        </ThemedText>

        <ThemedText type="subtitle">1. Date colectate</ThemedText>
        <ThemedText style={styles.paragraph}>
          Colectăm date de cont (email, nume, setări de profil) și date legate
          de sănătate pe care le introduci în aplicație: măsurători de glucoză,
          mese, rezultate analize, jurnale de tratament (insulină/medicamente),
          planuri de tratament și elemente ale planului. Datele sunt stocate în
          contul tău și sunt necesare pentru funcționalitățile aplicației.
        </ThemedText>

        <ThemedText type="subtitle">2. Scop și bază legală</ThemedText>
        <ThemedText style={styles.paragraph}>
          Procesăm aceste date pentru a oferi serviciile aplicației
          (monitorizare glucoză, jurnale, partajare cu echipa de îngrijire pe
          care o conectezi), pe baza consimțământului tău explicit pentru datele
          de sănătate și executarea contractului pentru datele de cont.
        </ThemedText>

        <ThemedText type="subtitle">3. Păstrare</ThemedText>
        <ThemedText style={styles.paragraph}>
          Păstrăm datele atât timp cât contul este activ. După ștergerea
          contului, datele sunt eliminate conform procedurilor interne, cu
          excepția situațiilor în care legea impune păstrarea.
        </ThemedText>

        <ThemedText type="subtitle">4. Drepturile tale (GDPR)</ThemedText>
        <ThemedText style={styles.paragraph}>
          Ai dreptul la acces, rectificare, ștergere („dreptul de a fi uitat”),
          restricționare și portabilitate a datelor. Poți exporta toate datele
          tale din aplicație (Setări → Exportă datele mele) și poți șterge
          contul (Setări → Șterge cont). Poți retrage consimțământul pentru
          datele de sănătate din Setări; în acest caz nu vom mai procesa date
          noi de sănătate și înregistrările existente pot fi blocate/șterse
          conform politicii.
        </ThemedText>

        <ThemedText type="subtitle">5. Procesare și locație</ThemedText>
        <ThemedText style={styles.paragraph}>
          Folosim Supabase (Postgres + Auth) ca procesator de date. Datele pot
          fi stocate pe infrastructura gestionată de Supabase, inclusiv în
          regiuni determinate de configurarea proiectului. Nu folosim cheia de
          serviciu în aplicația client; accesul la date este controlat prin
          autentificare și politici la nivel de rând (RLS).
        </ThemedText>

        <ThemedText type="subtitle">6. Contact</ThemedText>
        <ThemedText style={styles.paragraph}>
          Pentru exercitarea drepturilor sau pentru întrebări despre
          confidențialitate:{" "}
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
