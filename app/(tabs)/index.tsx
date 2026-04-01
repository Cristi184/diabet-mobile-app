import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, TextInput, TouchableOpacity, View } from "react-native";

import { DetailDrawer } from "@/components/detail-drawer";
import { GlucoseChart } from "@/components/glucose-chart";
import ParallaxScrollView from "@/components/parallax-scroll-view";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { Colors } from "@/constants/theme";
import { useAuth } from "@/contexts/auth";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { formatGlucose, useAppStore } from "@/store/app-store";
import { formatDateTime } from "@/utils/datetime";
import { toastError, toastSuccess } from "@/utils/toast";
import { router } from "expo-router";

export default function HomeScreen() {
  const {
    entries,
    unit,
    meals,
    treatments,
    careTeam,
    glucoseTargets,
    setGlucoseTargets,
    unreadDoctorMessages,
    hydrationError,
  } = useAppStore();
  const { updateProfile: updateSupabaseProfile } = useAuth();
  const latest = entries[0];
  const colorScheme = useColorScheme() ?? "light";
  const tint = Colors[colorScheme].tint;
  const [statsRange, setStatsRange] = useState<"24h" | "30d" | "90d">("24h");
  const [graphRange, setGraphRange] = useState<"3h" | "6h" | "24h">("6h");
  const [graphHistoryStep, setGraphHistoryStep] = useState(0);
  const [targetsDrawerOpen, setTargetsDrawerOpen] = useState(false);
  const [targetMinText, setTargetMinText] = useState("");
  const [targetMaxText, setTargetMaxText] = useState("");
  const [targetsSaving, setTargetsSaving] = useState(false);
  const [selected, setSelected] = useState<
    | { type: "glucose"; id: string }
    | { type: "meal"; id: string }
    | { type: "treatment"; id: string }
    | null
  >(null);

  const previous = entries.length > 1 ? entries[1] : null;
  const deltaMgDl =
    latest && previous ? latest.valueMgDl - previous.valueMgDl : null;

  const now = Date.now();
  const graphDurationMs =
    graphRange === "3h"
      ? 3 * 60 * 60 * 1000
      : graphRange === "6h"
        ? 6 * 60 * 60 * 1000
        : 24 * 60 * 60 * 1000;
  const oldestGraphTimestamp = useMemo(() => {
    const timestamps = [
      ...entries.map((entry) => entry.timestamp),
      ...meals.map((meal) => meal.timestamp),
      ...treatments.map((treatment) => treatment.timestamp),
    ];
    if (timestamps.length === 0) return null;
    return Math.min(...timestamps);
  }, [entries, meals, treatments]);

  useEffect(() => {
    setGraphHistoryStep(0);
  }, [graphRange]);

  const graphWindow = useMemo(() => {
    const end = now - graphHistoryStep * graphDurationMs;
    const start = end - graphDurationMs;
    const formatBoundary = (timestamp: number) =>
      new Date(timestamp).toLocaleString("ro-RO", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
    return {
      start,
      end,
      axis:
        graphRange === "3h"
          ? ("last3h" as const)
          : graphRange === "6h"
            ? ("last6h" as const)
            : ("last24h" as const),
      label:
        graphHistoryStep === 0
          ? graphRange === "3h"
            ? "Ultimele 3 ore"
            : graphRange === "6h"
              ? "Ultimele 6 ore"
              : "Ultimele 24h"
          : `${formatBoundary(start)} - ${formatBoundary(end)}`,
    };
  }, [graphDurationMs, graphHistoryStep, graphRange, now]);
  const canGoBack =
    oldestGraphTimestamp != null && graphWindow.start > oldestGraphTimestamp;
  const canGoForward = graphHistoryStep > 0;
  const statsWindow = useMemo(() => {
    const durationMsByRange = {
      "24h": 24 * 60 * 60 * 1000,
      "30d": 30 * 24 * 60 * 60 * 1000,
      "90d": 90 * 24 * 60 * 60 * 1000,
    } as const;
    const start = now - durationMsByRange[statsRange];
    const label =
      statsRange === "24h" ? "24h" : statsRange === "30d" ? "1 lună" : "3 luni";
    return { start, end: now, label };
  }, [now, statsRange]);
  const statsEntries = useMemo(
    () =>
      entries.filter(
        (e) =>
          e.timestamp >= statsWindow.start && e.timestamp <= statsWindow.end,
      ),
    [entries, statsWindow],
  );
  const avgMgDl =
    statsEntries.length === 0
      ? null
      : Math.round(
          statsEntries.reduce((sum, e) => sum + e.valueMgDl, 0) /
            statsEntries.length,
        );
  const inRangePct =
    statsEntries.length > 0
      ? Math.round(
          (statsEntries.filter(
            (e) =>
              e.valueMgDl >= glucoseTargets.glucoseMinMgDl &&
              e.valueMgDl <= glucoseTargets.glucoseMaxMgDl,
          ).length /
            statsEntries.length) *
            100,
        )
      : null;
  const readingsInRange = entries.filter(
    (e) =>
      e.timestamp >= graphWindow.start && e.timestamp < graphWindow.end,
  );
  const mealsInRange = meals.filter(
    (m) => m.timestamp >= graphWindow.start && m.timestamp < graphWindow.end,
  );
  const treatmentsInRange = treatments.filter(
    (t) => t.timestamp >= graphWindow.start && t.timestamp < graphWindow.end,
  );

  const mealsLast24h = meals.filter(
    (m) => m.timestamp >= now - 1000 * 60 * 60 * 24,
  );
  const entriesLast24h = entries.filter(
    (e) => e.timestamp >= now - 1000 * 60 * 60 * 24,
  );
  const carbsLast24h = mealsLast24h.reduce((sum, m) => sum + m.carbsG, 0);

  const insulinLast24h = treatments
    .filter(
      (t) =>
        t.timestamp >= now - 1000 * 60 * 60 * 24 &&
        t.treatmentType === "insulin",
    )
    .reduce((sum, t) => sum + t.dose, 0);
  const inRangeCount24h = entriesLast24h.filter(
    (e) =>
      e.valueMgDl >= glucoseTargets.glucoseMinMgDl &&
      e.valueMgDl <= glucoseTargets.glucoseMaxMgDl,
  ).length;
  const inRangePct24h =
    entriesLast24h.length > 0
      ? Math.round((inRangeCount24h / entriesLast24h.length) * 100)
      : null;

  const latestSensor = entries.find((e) => e.note === "Senzor");
  const sensorLabel = (() => {
    if (!latestSensor) return "Fără citiri senzor";
    const diffMin = Math.max(
      0,
      Math.round((now - latestSensor.timestamp) / (1000 * 60)),
    );
    if (diffMin <= 1) return "Senzor: acum";
    if (diffMin < 60) return `Senzor: acum ${diffMin} min`;
    const h = Math.floor(diffMin / 60);
    const m = diffMin % 60;
    return `Senzor: acum ${h}h ${m}m`;
  })();

  const selectedDetails = useMemo(() => {
    if (!selected) return null;
    if (selected.type === "glucose") {
      const entry = entries.find((e) => e.id === selected.id);
      return entry ? { type: "glucose" as const, entry } : null;
    }
    if (selected.type === "meal") {
      const entry = meals.find((m) => m.id === selected.id);
      return entry ? { type: "meal" as const, entry } : null;
    }
    const entry = treatments.find((t) => t.id === selected.id);
    return entry ? { type: "treatment" as const, entry } : null;
  }, [selected, entries, meals, treatments]);

  const status =
    latest == null
      ? null
      : latest.valueMgDl < glucoseTargets.glucoseMinMgDl
        ? { label: "Scăzută", color: "#ef4444" }
        : latest.valueMgDl > glucoseTargets.glucoseMaxMgDl
          ? { label: "Ridicată", color: "#f97316" }
          : { label: "În interval", color: "#22c55e" };
  const hasDoctorConnection = careTeam.some((member) => member.role === "Doctor");

  const targetUnitLabel = unit === "mg/dL" ? "mg/dL" : "mmol/L";

  const displayTargetMin = useMemo(
    () =>
      unit === "mg/dL"
        ? String(glucoseTargets.glucoseMinMgDl)
        : (glucoseTargets.glucoseMinMgDl / 18).toFixed(1),
    [glucoseTargets.glucoseMinMgDl, unit],
  );
  const displayTargetMax = useMemo(
    () =>
      unit === "mg/dL"
        ? String(glucoseTargets.glucoseMaxMgDl)
        : (glucoseTargets.glucoseMaxMgDl / 18).toFixed(1),
    [glucoseTargets.glucoseMaxMgDl, unit],
  );

  const openTargetsDrawer = () => {
    setTargetMinText(displayTargetMin);
    setTargetMaxText(displayTargetMax);
    setTargetsDrawerOpen(true);
  };

  const parseTargetValueToMgDl = (value: string) => {
    const parsed = Number(value.trim().replace(",", "."));
    if (!Number.isFinite(parsed) || parsed <= 0) return null;
    return unit === "mg/dL" ? Math.round(parsed) : Math.round(parsed * 18);
  };

  const saveTargets = async () => {
    const nextMin = parseTargetValueToMgDl(targetMinText);
    const nextMax = parseTargetValueToMgDl(targetMaxText);
    if (nextMin == null || nextMax == null) {
      toastError("Introdu valori valide pentru minim și maxim.");
      return;
    }
    if (nextMin >= nextMax) {
      toastError(
        "Valoarea minimă trebuie să fie mai mică decât valoarea maximă.",
      );
      return;
    }

    setTargetsSaving(true);
    try {
      await updateSupabaseProfile({
        glucose_min: String(nextMin),
        glucose_max: String(nextMax),
      });
      setGlucoseTargets({
        glucoseMinMgDl: nextMin,
        glucoseMaxMgDl: nextMax,
      });
      setTargetsDrawerOpen(false);
      toastSuccess("Ținta glicemiei a fost actualizată.");
    } catch (e) {
      const message =
        e instanceof Error ? e.message : "Nu am putut salva ținta glicemiei.";
      toastError(message);
    } finally {
      setTargetsSaving(false);
    }
  };

  return (
    <>
      <ParallaxScrollView
        headerBackgroundColor={{ light: "#E6F4FF", dark: "#0E2A33" }}
        headerImage={
          <View style={styles.header}>
            <View style={styles.headerRow}>
              <IconSymbol size={48} name="drop.fill" color={tint} />
              <View style={{ flex: 1 }}>
                <ThemedText type="title">Glucontrol</ThemedText>
                <ThemedText style={{ opacity: 0.8 }}>
                  Aplicație pacient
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
          <View style={styles.heroHeader}>
            <ThemedText type="subtitle">Acum</ThemedText>
            <ThemedText style={styles.sensorText}>{sensorLabel}</ThemedText>
          </View>

          <ThemedText type="title" style={styles.heroValue}>
            {latest ? formatGlucose(latest.valueMgDl, unit) : "—"}
          </ThemedText>

          <View style={styles.heroMetaRow}>
            <ThemedText style={styles.metricSub}>
              {latest
                ? formatDateTime(latest.timestamp)
                : "Nu există încă înregistrări"}
            </ThemedText>
            {deltaMgDl != null ? (
              <ThemedText
                style={[
                  styles.deltaText,
                  { color: deltaMgDl >= 0 ? "#f97316" : "#22c55e" },
                ]}
              >
                {deltaMgDl >= 0 ? "+" : ""}
                {deltaMgDl} mg/dL
              </ThemedText>
            ) : null}
          </View>

          {status ? (
            <ThemedText
              style={[
                styles.badge,
                { borderColor: status.color, color: status.color },
              ]}
            >
              {status.label} ({glucoseTargets.glucoseMinMgDl}-
              {glucoseTargets.glucoseMaxMgDl})
            </ThemedText>
          ) : null}

          <View style={styles.pills}>
            {[
              { key: "24h" as const, label: "24h" },
              { key: "30d" as const, label: "1 lună" },
              { key: "90d" as const, label: "3 luni" },
            ].map((option) => {
              const active = statsRange === option.key;
              return (
                <TouchableOpacity
                  key={option.key}
                  accessibilityRole="button"
                  onPress={() => setStatsRange(option.key)}
                  style={[
                    styles.pill,
                    {
                      borderColor: active ? tint : "rgba(127,127,127,0.25)",
                      backgroundColor: active ? `${tint}18` : "transparent",
                    },
                  ]}
                >
                  <ThemedText
                    style={{
                      color: active ? tint : Colors[colorScheme].text,
                      fontWeight: active ? "800" : "600",
                    }}
                  >
                    {option.label}
                  </ThemedText>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.kpiRow}>
            <View style={styles.kpiCard}>
              <ThemedText style={styles.kpiLabel}>Media</ThemedText>
              <ThemedText type="defaultSemiBold">
                {avgMgDl != null ? formatGlucose(avgMgDl, unit) : "—"}
              </ThemedText>
            </View>
            <View style={styles.kpiCard}>
              <ThemedText style={styles.kpiLabel}>În interval</ThemedText>
              <ThemedText type="defaultSemiBold">
                {inRangePct != null ? `${inRangePct}%` : "—"}
              </ThemedText>
            </View>
            <View style={styles.kpiCard}>
              <ThemedText style={styles.kpiLabel}>
                {`Citiri ${statsWindow.label}`}
              </ThemedText>
              <ThemedText type="defaultSemiBold">
                {statsEntries.length}
              </ThemedText>
            </View>
          </View>
        </ThemedView>

        <ThemedView style={styles.card}>
          <ThemedText type="subtitle">Rezumat rapid (24h)</ThemedText>
          <View style={styles.kpiRow}>
            <View style={styles.kpiCard}>
              <ThemedText style={styles.kpiLabel}>Carbohidrați</ThemedText>
              <ThemedText type="defaultSemiBold">{carbsLast24h} g</ThemedText>
            </View>
            <View style={styles.kpiCard}>
              <ThemedText style={styles.kpiLabel}>Insulină</ThemedText>
              <ThemedText type="defaultSemiBold">
                {insulinLast24h.toFixed(1)} U
              </ThemedText>
            </View>
            <View style={styles.kpiCard}>
              <ThemedText style={styles.kpiLabel}>Mese</ThemedText>
              <ThemedText type="defaultSemiBold">
                {mealsLast24h.length}
              </ThemedText>
            </View>
          </View>
        </ThemedView>

        <ThemedView style={styles.card}>
          <View style={styles.chartHeader}>
            <ThemedText type="subtitle">Grafic glucoză</ThemedText>
            <View style={styles.pills}>
              {[
                { key: "3h" as const, label: "3h" },
                { key: "6h" as const, label: "6h" },
                { key: "24h" as const, label: "24h" },
              ].map((option) => {
                const active = graphRange === option.key;
                return (
                  <TouchableOpacity
                    key={option.key}
                    accessibilityRole="button"
                    onPress={() => setGraphRange(option.key)}
                    style={[
                      styles.pill,
                      {
                        borderColor: active ? tint : "rgba(127,127,127,0.25)",
                        backgroundColor: active ? `${tint}18` : "transparent",
                      },
                    ]}
                  >
                    <ThemedText
                      style={{
                        color: active ? tint : Colors[colorScheme].text,
                        fontWeight: active ? "800" : "600",
                      }}
                    >
                      {option.label}
                    </ThemedText>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={styles.chartNavRow}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Arată perioada anterioară"
                disabled={!canGoBack}
                onPress={() => setGraphHistoryStep((current) => current + 1)}
                style={[
                  styles.navButton,
                  {
                    borderColor: canGoBack ? tint : "rgba(127,127,127,0.2)",
                    backgroundColor: canGoBack ? `${tint}12` : "transparent",
                    opacity: canGoBack ? 1 : 0.45,
                  },
                ]}
              >
                <IconSymbol name="chevron.left" size={22} color={tint} />
              </TouchableOpacity>

              <ThemedText style={styles.windowLabel}>{graphWindow.label}</ThemedText>

              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Revino spre perioada curentă"
                disabled={!canGoForward}
                onPress={() =>
                  setGraphHistoryStep((current) => Math.max(0, current - 1))
                }
                style={[
                  styles.navButton,
                  {
                    borderColor: canGoForward ? tint : "rgba(127,127,127,0.2)",
                    backgroundColor: canGoForward ? `${tint}12` : "transparent",
                    opacity: canGoForward ? 1 : 0.45,
                  },
                ]}
              >
                <IconSymbol name="chevron.right" size={22} color={tint} />
              </TouchableOpacity>
            </View>
          </View>

          <GlucoseChart
            glucoseEntries={readingsInRange}
            meals={mealsInRange}
            treatments={treatmentsInRange}
            targets={glucoseTargets}
            unit={unit}
            height={280}
            selected={selected}
            onLegendPress={(section) => {
              if (section === "target") {
                openTargetsDrawer();
                return;
              }
              const tab =
                section === "glucose"
                  ? "glucose"
                  : section === "meals"
                    ? "meals"
                    : "treatment";
              router.push({
                pathname: "/(tabs)/logs",
                params: { tab, _ts: String(Date.now()) },
              });
            }}
            timeWindow={
              {
                startTs: graphWindow.start,
                endTs: graphWindow.end,
                axis: graphWindow.axis,
              }
            }
            onSelect={(ev) => {
              if (ev.type === "glucose")
                setSelected({ type: "glucose", id: ev.entry.id });
              if (ev.type === "meal")
                setSelected({ type: "meal", id: ev.entry.id });
              if (ev.type === "treatment")
                setSelected({ type: "treatment", id: ev.entry.id });
            }}
          />
          {readingsInRange.length < 1 ? (
            <ThemedText style={{ opacity: 0.8 }}>
              Nu există citiri în acest interval.
            </ThemedText>
          ) : null}
        </ThemedView>

        <ThemedView style={styles.card}>
          <ThemedText type="subtitle">Acțiuni rapide</ThemedText>
          <View style={styles.actionsRow}>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() =>
                router.push({
                  pathname: "/(tabs)/logs",
                  params: {
                    tab: "glucose",
                    focus: "value",
                    _ts: String(Date.now()),
                  },
                })
              }
              style={[styles.primaryButton, { backgroundColor: tint }]}
            >
              <ThemedText style={styles.primaryButtonText}>
                + Adaugă glicemie
              </ThemedText>
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityRole="button"
              onPress={() =>
                router.push({
                  pathname: "/(tabs)/logs",
                  params: { tab: "meals" },
                })
              }
              style={[styles.secondaryButton, { borderColor: tint }]}
            >
              <ThemedText style={[styles.secondaryButtonText, { color: tint }]}>
                + Adaugă masă
              </ThemedText>
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityRole="button"
              onPress={() =>
                router.push({
                  pathname: "/(tabs)/logs",
                  params: { tab: "treatment" },
                })
              }
              style={[styles.secondaryButton, { borderColor: tint }]}
            >
              <ThemedText style={[styles.secondaryButtonText, { color: tint }]}>
                + Adaugă tratament
              </ThemedText>
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => router.push("/(tabs)/logs")}
              style={[styles.secondaryButton, { borderColor: tint }]}
            >
              <ThemedText style={[styles.secondaryButtonText, { color: tint }]}>
                Vezi jurnale
              </ThemedText>
            </TouchableOpacity>
          </View>
        </ThemedView>

        <ThemedView style={styles.card}>
          <ThemedText type="subtitle">Jurnale</ThemedText>
          <View style={styles.actionsRow}>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() =>
                router.push({
                  pathname: "/(tabs)/logs",
                  params: { tab: "glucose", _ts: String(Date.now()) },
                })
              }
              style={[styles.secondaryButton, { borderColor: tint }]}
            >
              <ThemedText style={[styles.secondaryButtonText, { color: tint }]}>
                Jurnal glucoză
              </ThemedText>
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityRole="button"
              onPress={() =>
                router.push({
                  pathname: "/(tabs)/logs",
                  params: { tab: "meals" },
                })
              }
              style={[styles.secondaryButton, { borderColor: tint }]}
            >
              <ThemedText style={[styles.secondaryButtonText, { color: tint }]}>
                Jurnal mese
              </ThemedText>
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityRole="button"
              onPress={() =>
                router.push({
                  pathname: "/(tabs)/logs",
                  params: { tab: "labs" },
                })
              }
              style={[styles.secondaryButton, { borderColor: tint }]}
            >
              <ThemedText style={[styles.secondaryButtonText, { color: tint }]}>
                Rezultate laborator
              </ThemedText>
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityRole="button"
              onPress={() =>
                router.push({
                  pathname: "/(tabs)/logs",
                  params: { tab: "treatment" },
                })
              }
              style={[styles.secondaryButton, { borderColor: tint }]}
            >
              <ThemedText style={[styles.secondaryButtonText, { color: tint }]}>
                Tratament
              </ThemedText>
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityRole="button"
              onPress={() =>
                router.push({
                  pathname: "/(tabs)/logs",
                  params: { tab: "plan" },
                })
              }
              style={[styles.secondaryButton, { borderColor: tint }]}
            >
              <ThemedText style={[styles.secondaryButtonText, { color: tint }]}>
                Plan tratament
              </ThemedText>
            </TouchableOpacity>
          </View>
        </ThemedView>

        <ThemedView style={styles.card}>
          <ThemedText type="subtitle">Funcții pacient</ThemedText>
          <View style={styles.actionsRow}>
            {hasDoctorConnection ? (
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => router.push("/(tabs)/messages")}
                style={[styles.secondaryButton, { borderColor: tint }]}
              >
                <ThemedText
                  style={[styles.secondaryButtonText, { color: tint }]}
                >
                  Mesaje
                  {unreadDoctorMessages > 0 ? ` (${unreadDoctorMessages})` : ""}
                </ThemedText>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => router.push("/(tabs)/ai-chat")}
              style={[styles.secondaryButton, { borderColor: tint }]}
            >
              <ThemedText style={[styles.secondaryButtonText, { color: tint }]}>
                Chat AI
              </ThemedText>
            </TouchableOpacity>
          </View>
        </ThemedView>
      </ParallaxScrollView>

      <ChartDetailsDrawer
        open={!!selectedDetails}
        onClose={() => setSelected(null)}
        selectedDetails={selectedDetails}
        unit={unit}
      />

      <DetailDrawer
        open={targetsDrawerOpen}
        title="Modifică ținta"
        onClose={() => {
          if (targetsSaving) return;
          setTargetsDrawerOpen(false);
        }}
      >
        <ThemedText style={{ opacity: 0.8 }}>
          Setează pragurile minime și maxime folosite pentru statusul și zona
          „În interval”.
        </ThemedText>
        <ThemedText
          style={styles.label}
        >{`Minim (${targetUnitLabel})`}</ThemedText>
        <TextInput
          value={targetMinText}
          onChangeText={setTargetMinText}
          editable={!targetsSaving}
          keyboardType="decimal-pad"
          placeholder={targetUnitLabel === "mg/dL" ? "70" : "3.9"}
          placeholderTextColor="rgba(127,127,127,0.7)"
          style={[
            styles.input,
            {
              color: Colors[colorScheme].text,
              borderColor: "rgba(127,127,127,0.25)",
            },
          ]}
        />
        <ThemedText
          style={styles.label}
        >{`Maxim (${targetUnitLabel})`}</ThemedText>
        <TextInput
          value={targetMaxText}
          onChangeText={setTargetMaxText}
          editable={!targetsSaving}
          keyboardType="decimal-pad"
          placeholder={targetUnitLabel === "mg/dL" ? "180" : "10.0"}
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
          disabled={targetsSaving}
          onPress={() => {
            void saveTargets();
          }}
          style={[
            styles.primaryButton,
            { backgroundColor: tint, opacity: targetsSaving ? 0.6 : 1 },
          ]}
        >
          <ThemedText style={styles.primaryButtonText}>
            {targetsSaving ? "Se salvează..." : "Salvează ținta"}
          </ThemedText>
        </TouchableOpacity>
      </DetailDrawer>
    </>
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
  metricsRow: {
    flexDirection: "row",
    gap: 16,
  },
  metric: {
    flex: 1,
    gap: 6,
  },
  metricLabel: {
    opacity: 0.8,
  },
  metricValue: {
    fontSize: 28,
    lineHeight: 32,
  },
  metricSub: {
    opacity: 0.7,
  },
  label: {
    opacity: 0.8,
  },
  heroHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
  },
  heroValue: {
    fontSize: 40,
    lineHeight: 44,
  },
  heroMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  sensorText: {
    opacity: 0.75,
    fontSize: 12,
  },
  deltaText: {
    fontWeight: "800",
  },
  kpiRow: {
    flexDirection: "row",
    gap: 10,
  },
  kpiCard: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(127,127,127,0.3)",
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 10,
    minHeight: 64,
    justifyContent: "center",
    gap: 3,
  },
  kpiLabel: {
    opacity: 0.7,
    fontSize: 12,
  },
  actionsRow: {
    gap: 12,
  },
  primaryButton: {
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: "center",
    minHeight: 52,
    justifyContent: "center",
  },
  primaryButtonText: {
    color: "white",
    fontWeight: "800",
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    fontSize: 16,
    minHeight: 48,
  },
  secondaryButton: {
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: "center",
    borderWidth: 1,
    minHeight: 52,
    justifyContent: "center",
  },
  secondaryButtonText: {
    fontWeight: "800",
  },
  badge: {
    alignSelf: "flex-start",
    marginTop: 8,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 12,
    lineHeight: 14,
    fontWeight: "700",
  },
  pills: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  chartHeader: {
    gap: 10,
  },
  chartNavRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  navButton: {
    borderWidth: 1,
    borderRadius: 12,
    minHeight: 44,
    minWidth: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  windowLabel: {
    flex: 1,
    textAlign: "center",
    fontWeight: "700",
    opacity: 0.85,
  },
  pill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 12,
    paddingHorizontal: 14,
    minHeight: 48,
    justifyContent: "center",
  },
});

function ChartDetailsDrawer({
  open,
  onClose,
  selectedDetails,
  unit,
}: {
  open: boolean;
  onClose: () => void;
  selectedDetails:
    | {
        type: "glucose";
        entry: {
          valueMgDl: number;
          timestamp: number;
          meal?: string;
          note?: string;
        };
      }
    | {
        type: "meal";
        entry: {
          name: string;
          timestamp: number;
          carbsG: number;
          proteinG?: number;
          calories?: number;
          note?: string;
        };
      }
    | {
        type: "treatment";
        entry: {
          treatmentType: "insulin" | "medication";
          insulinType?: "basal" | "rapid";
          medicationName?: string;
          dose: number;
          doseUnit: string;
          timestamp: number;
          notes?: string;
        };
      }
    | null;
  unit: Parameters<typeof formatGlucose>[1];
}) {
  const title =
    selectedDetails?.type === "glucose"
      ? "Detalii glucoză"
      : selectedDetails?.type === "meal"
        ? "Detalii masă"
        : selectedDetails?.type === "treatment"
          ? "Detalii tratament"
          : "";

  return (
    <DetailDrawer open={open} title={title} onClose={onClose}>
      {selectedDetails?.type === "glucose" ? (
        <>
          <ThemedText type="title" style={{ fontSize: 24, lineHeight: 28 }}>
            {formatGlucose(selectedDetails.entry.valueMgDl, unit)}
          </ThemedText>
          <ThemedText style={{ opacity: 0.75 }}>
            {formatDateTime(selectedDetails.entry.timestamp)}
          </ThemedText>
          {selectedDetails.entry.meal ? (
            <ThemedText style={{ opacity: 0.85 }}>
              Context: {selectedDetails.entry.meal}
            </ThemedText>
          ) : null}
          {selectedDetails.entry.note ? (
            <ThemedText style={{ opacity: 0.85 }}>
              Notă: {selectedDetails.entry.note}
            </ThemedText>
          ) : null}
        </>
      ) : null}

      {selectedDetails?.type === "meal" ? (
        <>
          <ThemedText type="defaultSemiBold">
            {selectedDetails.entry.name}
          </ThemedText>
          <ThemedText style={{ opacity: 0.75 }}>
            {formatDateTime(selectedDetails.entry.timestamp)}
          </ThemedText>
          <ThemedText style={{ opacity: 0.85 }}>
            Carbohidrați: {selectedDetails.entry.carbsG}g
          </ThemedText>
          {selectedDetails.entry.proteinG != null ? (
            <ThemedText style={{ opacity: 0.85 }}>
              Proteine: {selectedDetails.entry.proteinG}g
            </ThemedText>
          ) : null}
          {selectedDetails.entry.calories != null ? (
            <ThemedText style={{ opacity: 0.85 }}>
              Calorii: {selectedDetails.entry.calories}
            </ThemedText>
          ) : null}
          {selectedDetails.entry.note ? (
            <ThemedText style={{ opacity: 0.85 }}>
              Notă: {selectedDetails.entry.note}
            </ThemedText>
          ) : null}
        </>
      ) : null}

      {selectedDetails?.type === "treatment" ? (
        <>
          <ThemedText style={{ opacity: 0.75 }}>
            {formatDateTime(selectedDetails.entry.timestamp)}
          </ThemedText>
          <ThemedText type="defaultSemiBold">
            {selectedDetails.entry.treatmentType === "insulin"
              ? selectedDetails.entry.insulinType === "basal"
                ? "Insulină bazală"
                : "Insulină rapidă"
              : (selectedDetails.entry.medicationName ?? "Medicație")}
          </ThemedText>
          <ThemedText style={{ opacity: 0.85 }}>
            Doză: {selectedDetails.entry.dose} {selectedDetails.entry.doseUnit}
          </ThemedText>
          {selectedDetails.entry.notes ? (
            <ThemedText style={{ opacity: 0.85 }}>
              Notițe: {selectedDetails.entry.notes}
            </ThemedText>
          ) : null}
        </>
      ) : null}
    </DetailDrawer>
  );
}
