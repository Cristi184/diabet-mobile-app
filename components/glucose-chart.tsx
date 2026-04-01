import { Colors } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import type {
  GlucoseEntry,
  MealEntry,
  TreatmentEntry,
} from "@/store/app-store";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type ViewStyle,
} from "react-native";
import Svg, {
  Circle,
  G,
  Line,
  Polyline,
  Rect,
  Text as SvgText,
} from "react-native-svg";

type MarkerPoint<T> = { x: number; y: number; entry: T };
type SelectedChartItem =
  | { type: "glucose"; id: string }
  | { type: "meal"; id: string }
  | { type: "treatment"; id: string }
  | null;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function formatGlucoseValue(valueMgDl: number, unit: "mg/dL" | "mmol/L") {
  if (unit === "mg/dL") return `${valueMgDl} mg/dL`;
  return `${(valueMgDl / 18).toFixed(1)} mmol/L`;
}

export function GlucoseChart({
  glucoseEntries,
  meals,
  treatments,
  targets,
  unit = "mg/dL",
  yDomain,
  timeWindow,
  height = 220,
  style,
  selected = null,
  onSelect,
  onLegendPress,
}: {
  glucoseEntries: GlucoseEntry[];
  meals: MealEntry[];
  treatments: TreatmentEntry[];
  targets: { glucoseMinMgDl: number; glucoseMaxMgDl: number };
  unit?: "mg/dL" | "mmol/L";
  yDomain?: { min: number; max: number; tickStep?: number };
  timeWindow?: {
    startTs: number;
    endTs: number;
    axis?: "day24" | "last3h" | "last6h" | "last24h";
  };
  height?: number;
  style?: ViewStyle;
  selected?: SelectedChartItem;
  onSelect?: (
    event:
      | { type: "glucose"; entry: GlucoseEntry }
      | { type: "meal"; entry: MealEntry }
      | { type: "treatment"; entry: TreatmentEntry },
  ) => void;
  onLegendPress?: (
    section: "glucose" | "meals" | "treatment" | "target",
  ) => void;
}) {
  const colorScheme = useColorScheme() ?? "light";
  const theme = Colors[colorScheme];
  const [width, setWidth] = useState(0);
  const [activeTooltip, setActiveTooltip] = useState<MarkerPoint<GlucoseEntry> | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressedTargetRef = useRef<
    | {
        kind: "glucose" | "meal" | "treatment";
        x: number;
        y: number;
        entry: GlucoseEntry | MealEntry | TreatmentEntry;
      }
    | null
  >(null);
  const longPressTriggeredRef = useRef(false);

  const { points, yMin, yMax, xMin, xMax, axisMode, yTickStep } =
    useMemo(() => {
      const sorted = [...glucoseEntries].sort(
        (a, b) => a.timestamp - b.timestamp,
      );
      const xMin = timeWindow?.startTs ?? sorted[0]?.timestamp ?? 0;
      const rawXMax =
        timeWindow?.endTs ?? sorted[sorted.length - 1]?.timestamp ?? 1;
      const xMax = rawXMax > xMin ? rawXMax : xMin + 1;

      let yMin: number;
      let yMax: number;
      let yTickStep = 20;

      if (yDomain) {
        yMin = Math.max(0, Math.floor(yDomain.min));
        yMax = Math.max(yMin + 1, Math.ceil(yDomain.max));
        if (
          typeof yDomain.tickStep === "number" &&
          Number.isFinite(yDomain.tickStep) &&
          yDomain.tickStep > 0
        ) {
          yTickStep = yDomain.tickStep;
        }
      } else {
        const values = sorted.map((r) => r.valueMgDl);
        const minV = Math.min(
          targets.glucoseMinMgDl,
          ...(values.length ? values : [targets.glucoseMinMgDl]),
        );
        const maxV = Math.max(
          targets.glucoseMaxMgDl,
          ...(values.length ? values : [targets.glucoseMaxMgDl]),
        );

        // Add some padding to Y range.
        const pad = 20;
        const step = 20;
        yMin = Math.max(0, Math.floor((minV - pad) / step) * step);
        yMax = Math.ceil((maxV + pad) / step) * step;
        yTickStep = step;
      }

      return {
        points: sorted,
        yMin,
        yMax,
        xMin,
        xMax,
        axisMode: timeWindow?.axis ?? null,
        yTickStep,
      };
    }, [
      glucoseEntries,
      targets.glucoseMinMgDl,
      targets.glucoseMaxMgDl,
      timeWindow,
      yDomain,
    ]);

  const chart = useMemo(() => {
    if (width <= 0) return null;

    const padding = { left: 40, right: 14, top: 16, bottom: 30 };
    const chartWidth = Math.max(1, width - padding.left - padding.right);
    const chartHeight = Math.max(1, height - padding.top - padding.bottom);

    const xForTimestamp = (ts: number) => {
      if (xMax === xMin) return padding.left;
      return padding.left + ((ts - xMin) / (xMax - xMin)) * chartWidth;
    };
    const yForValue = (value: number) => {
      if (yMax === yMin) return padding.top + chartHeight;
      return (
        padding.top +
        (1 - (value - yMin) / Math.max(1, yMax - yMin)) * chartHeight
      );
    };

    const interpolateGlucoseAt = (ts: number) => {
      let before: GlucoseEntry | null = null;
      let after: GlucoseEntry | null = null;

      for (const entry of points) {
        if (entry.timestamp <= ts) before = entry;
        if (entry.timestamp >= ts) {
          after = entry;
          break;
        }
      }

      if (before && after) {
        if (before.timestamp === after.timestamp) return before.valueMgDl;
        const ratio =
          (ts - before.timestamp) / (after.timestamp - before.timestamp);
        return before.valueMgDl + (after.valueMgDl - before.valueMgDl) * ratio;
      }
      if (before) return before.valueMgDl;
      if (after) return after.valueMgDl;
      return (targets.glucoseMinMgDl + targets.glucoseMaxMgDl) / 2;
    };

    const mealMarkers: MarkerPoint<MealEntry>[] = meals
      .filter((m) => m.timestamp >= xMin && m.timestamp <= xMax)
      .map((entry) => {
        return {
          x: xForTimestamp(entry.timestamp),
          y: yForValue(interpolateGlucoseAt(entry.timestamp)),
          entry,
        };
      });

    const treatmentMarkers: MarkerPoint<TreatmentEntry>[] = treatments
      .filter((t) => t.timestamp >= xMin && t.timestamp <= xMax)
      .map((entry) => {
        return {
          x: xForTimestamp(entry.timestamp),
          y: yForValue(interpolateGlucoseAt(entry.timestamp)),
          entry,
        };
      });

    const formatTick = (ts: number) =>
      new Date(ts).toLocaleTimeString("ro-RO", {
        hour: "2-digit",
        minute: "2-digit",
      });

    const xAxisLabels =
      axisMode === "day24"
        ? [
            { x: xForTimestamp(xMin), text: "00:00", anchor: "start" as const },
            {
              x: xForTimestamp(xMin + 6 * 60 * 60 * 1000),
              text: "06:00",
              anchor: "middle" as const,
            },
            {
              x: xForTimestamp(xMin + 12 * 60 * 60 * 1000),
              text: "12:00",
              anchor: "middle" as const,
            },
            {
              x: xForTimestamp(xMin + 18 * 60 * 60 * 1000),
              text: "18:00",
              anchor: "middle" as const,
            },
            { x: xForTimestamp(xMax), text: "24:00", anchor: "end" as const },
          ]
        : axisMode === "last3h"
          ? [
              {
                x: xForTimestamp(xMin),
                text: formatTick(xMin),
                anchor: "start" as const,
              },
              {
                x: xForTimestamp(xMin + 60 * 60 * 1000),
                text: formatTick(xMin + 60 * 60 * 1000),
                anchor: "middle" as const,
              },
              {
                x: xForTimestamp(xMin + 2 * 60 * 60 * 1000),
                text: formatTick(xMin + 2 * 60 * 60 * 1000),
                anchor: "middle" as const,
              },
              {
                x: xForTimestamp(xMax),
                text: formatTick(xMax),
                anchor: "end" as const,
              },
            ]
        : axisMode === "last6h"
          ? [
              {
                x: xForTimestamp(xMin),
                text: formatTick(xMin),
                anchor: "start" as const,
              },
              {
                x: xForTimestamp(xMin + 2 * 60 * 60 * 1000),
                text: formatTick(xMin + 2 * 60 * 60 * 1000),
                anchor: "middle" as const,
              },
              {
                x: xForTimestamp(xMin + 4 * 60 * 60 * 1000),
                text: formatTick(xMin + 4 * 60 * 60 * 1000),
                anchor: "middle" as const,
              },
              {
                x: xForTimestamp(xMax),
                text: formatTick(xMax),
                anchor: "end" as const,
              },
            ]
          : axisMode === "last24h"
            ? [
                {
                  x: xForTimestamp(xMin),
                  text: formatTick(xMin),
                  anchor: "start" as const,
                },
                {
                  x: xForTimestamp(xMin + 8 * 60 * 60 * 1000),
                  text: formatTick(xMin + 8 * 60 * 60 * 1000),
                  anchor: "middle" as const,
                },
                {
                  x: xForTimestamp(xMin + 16 * 60 * 60 * 1000),
                  text: formatTick(xMin + 16 * 60 * 60 * 1000),
                  anchor: "middle" as const,
                },
                {
                  x: xForTimestamp(xMax),
                  text: formatTick(xMax),
                  anchor: "end" as const,
                },
              ]
        : [
            { x: xForTimestamp(xMin), text: formatTick(xMin), anchor: "start" as const },
            {
              x: xForTimestamp(Math.round((xMin + xMax) / 2)),
              text: formatTick(Math.round((xMin + xMax) / 2)),
              anchor: "middle" as const,
            },
            { x: xForTimestamp(xMax), text: formatTick(xMax), anchor: "end" as const },
          ];

    const yTicks: number[] = [];
    const tickStep = Math.max(1, Math.round(yTickStep));
    for (let v = yMin; v <= yMax; v += tickStep) yTicks.push(v);
    if (yTicks.length === 0) yTicks.push(yMin, yMax);

    const glucoseMarkers: MarkerPoint<GlucoseEntry>[] = points.map((entry) => ({
      x: xForTimestamp(entry.timestamp),
      y: yForValue(entry.valueMgDl),
      entry,
    }));
    const linePoints = glucoseMarkers
      .map((marker) => `${marker.x.toFixed(1)},${marker.y.toFixed(1)}`)
      .join(" ");
    const hitTargets = [
      ...glucoseMarkers.map((marker) => ({
        kind: "glucose" as const,
        x: marker.x,
        y: marker.y,
        entry: marker.entry,
      })),
      ...mealMarkers.map((marker) => ({
        kind: "meal" as const,
        x: marker.x,
        y: marker.y,
        entry: marker.entry,
      })),
      ...treatmentMarkers.map((marker) => ({
        kind: "treatment" as const,
        x: marker.x,
        y: marker.y,
        entry: marker.entry,
      })),
    ];

    const selectedGlucoseMarker =
      selected?.type === "glucose"
        ? glucoseMarkers.find((marker) => marker.entry.id === selected.id) ?? null
        : null;
    const selectedMealMarker =
      selected?.type === "meal"
        ? mealMarkers.find((marker) => marker.entry.id === selected.id)
        : null;
    const selectedTreatmentMarker =
      selected?.type === "treatment"
        ? treatmentMarkers.find((marker) => marker.entry.id === selected.id)
        : null;

    return {
      points,
      padding,
      linePoints,
      yTicks,
      targetMinY: yForValue(targets.glucoseMinMgDl),
      targetMaxY: yForValue(targets.glucoseMaxMgDl),
      targetBandFill:
        colorScheme === "dark"
          ? "rgba(34,197,94,0.16)"
          : "rgba(34,197,94,0.12)",
      glucoseMarkers,
      mealMarkers,
      treatmentMarkers,
      hitTargets,
      xAxisLabels,
      selectedGlucoseMarker,
      selectedMealMarker,
      selectedTreatmentMarker,
    };
  }, [
    points,
    width,
    height,
    meals,
    treatments,
    xMin,
    xMax,
    yMin,
    yMax,
    yTickStep,
    axisMode,
    colorScheme,
    selected,
    targets.glucoseMinMgDl,
    targets.glucoseMaxMgDl,
  ]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    };
  }, []);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  return (
    <View
      style={[styles.container, style]}
      collapsable={false}
      onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => {
        if (!chart) return;
        const { locationX, locationY } = e.nativeEvent;
        const THRESHOLD_PX = 18;
        let best:
          | {
              d2: number;
              target: (typeof chart.hitTargets)[number];
            }
          | null = null;
        for (const target of chart.hitTargets) {
          const dx = target.x - locationX;
          const dy = target.y - locationY;
          const d2 = dx * dx + dy * dy;
          if (!best || d2 < best.d2) best = { d2, target };
        }
        if (!best || best.d2 > THRESHOLD_PX * THRESHOLD_PX) {
          pressedTargetRef.current = null;
          setActiveTooltip(null);
          return;
        }
        pressedTargetRef.current = best.target;
        longPressTriggeredRef.current = false;
        clearLongPressTimer();
        if (best.target.kind === "glucose") {
          longPressTimerRef.current = setTimeout(() => {
            longPressTriggeredRef.current = true;
            const marker =
              chart.glucoseMarkers.find(
                (item) => item.entry.id === (best.target.entry as GlucoseEntry).id,
              ) ?? null;
            setActiveTooltip(marker);
          }, 260);
        }
      }}
      onResponderMove={(e) => {
        if (!pressedTargetRef.current) return;
        const { locationX, locationY } = e.nativeEvent;
        const dx = pressedTargetRef.current.x - locationX;
        const dy = pressedTargetRef.current.y - locationY;
        if (dx * dx + dy * dy > 24 * 24) {
          clearLongPressTimer();
          if (!longPressTriggeredRef.current) pressedTargetRef.current = null;
          if (longPressTriggeredRef.current) setActiveTooltip(null);
        }
      }}
      onResponderRelease={() => {
        const target = pressedTargetRef.current;
        clearLongPressTimer();
        if (!target) return;
        if (longPressTriggeredRef.current) {
          setActiveTooltip(null);
        } else {
          if (target.kind === "glucose") {
            onSelect?.({ type: "glucose", entry: target.entry as GlucoseEntry });
          }
          if (target.kind === "meal") {
            onSelect?.({ type: "meal", entry: target.entry as MealEntry });
          }
          if (target.kind === "treatment") {
            onSelect?.({
              type: "treatment",
              entry: target.entry as TreatmentEntry,
            });
          }
        }
        pressedTargetRef.current = null;
        longPressTriggeredRef.current = false;
      }}
      onResponderTerminate={() => {
        clearLongPressTimer();
        pressedTargetRef.current = null;
        longPressTriggeredRef.current = false;
        setActiveTooltip(null);
      }}
    >
      <View style={styles.legendRow}>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => onLegendPress?.("glucose")}
          style={styles.legendItem}
        >
          <View style={[styles.legendDot, { backgroundColor: "#22c55e" }]} />
          <Text style={[styles.legendText, { color: theme.text }]}>Glucoza</Text>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => onLegendPress?.("meals")}
          style={styles.legendItem}
        >
          <View style={[styles.legendDot, { backgroundColor: "#f97316" }]} />
          <Text style={[styles.legendText, { color: theme.text }]}>Masa</Text>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => onLegendPress?.("treatment")}
          style={styles.legendItem}
        >
          <View style={[styles.legendDot, { backgroundColor: "#8b5cf6" }]} />
          <Text style={[styles.legendText, { color: theme.text }]}>
            Tratament
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => onLegendPress?.("target")}
          style={styles.legendItem}
        >
          <View
            style={[
              styles.legendBand,
              { backgroundColor: chart?.targetBandFill ?? "rgba(34,197,94,0.12)" },
            ]}
          />
          <Text style={[styles.legendText, { color: theme.text }]}>Tinta</Text>
        </TouchableOpacity>
      </View>
      {!chart ? (
        <View
          style={[
            styles.empty,
            { height, borderColor: "rgba(127,127,127,0.25)" },
          ]}
        >
          {/* keep native text minimal; parent can explain */}
        </View>
      ) : (
        <Svg width={width} height={height} style={styles.chartSvg}>
          <G>
            <Rect
              x={chart.padding.left}
              y={Math.min(chart.targetMinY, chart.targetMaxY)}
              width={Math.max(
                1,
                width - chart.padding.left - chart.padding.right,
              )}
              height={Math.abs(chart.targetMinY - chart.targetMaxY)}
              fill={chart.targetBandFill}
              rx={10}
              ry={10}
            />
            {chart.yTicks.map((tick) => {
              const y =
                chart.padding.top +
                (1 - (tick - yMin) / Math.max(1, yMax - yMin)) *
                  Math.max(1, height - chart.padding.top - chart.padding.bottom);
              return (
                <G key={`ytick-${tick}`}>
                  <Line
                    x1={chart.padding.left}
                    x2={width - chart.padding.right}
                    y1={y}
                    y2={y}
                    stroke="rgba(127,127,127,0.25)"
                    strokeWidth={1}
                    strokeDasharray="5 10"
                  />
                  <SvgText
                    x={chart.padding.left - 6}
                    y={y + 4}
                    fontSize={11}
                    fill={theme.text}
                    textAnchor="end"
                    opacity={0.85}
                  >
                    {String(tick)}
                  </SvgText>
                </G>
              );
            })}
            <Line
              x1={chart.padding.left}
              x2={width - chart.padding.right}
              y1={chart.targetMinY}
              y2={chart.targetMinY}
              stroke="rgba(239,68,68,0.7)"
              strokeWidth={1}
              strokeDasharray="6 4"
            />
            <Line
              x1={chart.padding.left}
              x2={width - chart.padding.right}
              y1={chart.targetMaxY}
              y2={chart.targetMaxY}
              stroke="rgba(249,115,22,0.7)"
              strokeWidth={1}
              strokeDasharray="6 4"
            />
            <SvgText
              x={chart.padding.left + 4}
              y={Math.min(
                height - 10,
                Math.max(chart.padding.top + 10, chart.targetMinY + 12),
              )}
              fontSize={10}
              fill="rgba(239,68,68,0.9)"
            >
              {`Min ${targets.glucoseMinMgDl}`}
            </SvgText>
            <SvgText
              x={chart.padding.left + 4}
              y={Math.min(
                height - 10,
                Math.max(chart.padding.top + 10, chart.targetMaxY - 6),
              )}
              fontSize={10}
              fill="rgba(249,115,22,0.9)"
            >
              {`Max ${targets.glucoseMaxMgDl}`}
            </SvgText>
            {chart.xAxisLabels.map((label, index) => (
              <SvgText
                key={`xlabel-${index}`}
                x={label.x}
                y={height - 6}
                fontSize={11}
                fill={theme.text}
                opacity={0.85}
                textAnchor={label.anchor}
              >
                {label.text}
              </SvgText>
            ))}
            {chart.glucoseMarkers.length >= 2 ? (
              <Polyline
                points={chart.linePoints}
                fill="none"
                stroke="#22c55e"
                strokeWidth={3}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ) : null}
            {chart.glucoseMarkers.map((marker) => {
              const isSelected =
                chart.selectedGlucoseMarker?.entry.id === marker.entry.id;
              const isTooltip = activeTooltip?.entry.id === marker.entry.id;
              return (
                <G key={`glucose-${marker.entry.id}`}>
                  {isSelected || isTooltip ? (
                    <Circle
                      cx={marker.x}
                      cy={marker.y}
                      r={11}
                      fill="rgba(34,197,94,0.18)"
                      stroke="#22c55e"
                      strokeWidth={2}
                    />
                  ) : null}
                  <Circle
                    cx={marker.x}
                    cy={marker.y}
                    r={isSelected || isTooltip ? 5 : 4}
                    fill="#22c55e"
                    stroke="#ffffff"
                    strokeWidth={2}
                  />
                </G>
              );
            })}
            {activeTooltip ? (
              <G>
                <Rect
                  x={clamp(
                    activeTooltip.x - 52,
                    chart.padding.left,
                    width - chart.padding.right - 104,
                  )}
                  y={Math.max(8, activeTooltip.y - 56)}
                  width={104}
                  height={40}
                  rx={12}
                  ry={12}
                  fill={
                    colorScheme === "dark"
                      ? "rgba(15,23,42,0.96)"
                      : "rgba(255,255,255,0.96)"
                  }
                  stroke={
                    colorScheme === "dark"
                      ? "rgba(148,163,184,0.35)"
                      : "rgba(15,23,42,0.12)"
                  }
                  strokeWidth={1}
                />
                <SvgText
                  x={clamp(
                    activeTooltip.x,
                    chart.padding.left + 52,
                    width - chart.padding.right - 52,
                  )}
                  y={Math.max(24, activeTooltip.y - 38)}
                  fontSize={11}
                  fill={theme.text}
                  fontWeight="700"
                  textAnchor="middle"
                >
                  {formatGlucoseValue(activeTooltip.entry.valueMgDl, unit)}
                </SvgText>
                <SvgText
                  x={clamp(
                    activeTooltip.x,
                    chart.padding.left + 52,
                    width - chart.padding.right - 52,
                  )}
                  y={Math.max(38, activeTooltip.y - 22)}
                  fontSize={10}
                  fill={
                    colorScheme === "dark"
                      ? "rgba(255,255,255,0.72)"
                      : "rgba(17,24,39,0.64)"
                  }
                  textAnchor="middle"
                >
                  {new Date(activeTooltip.entry.timestamp).toLocaleTimeString(
                    "ro-RO",
                    {
                      hour: "2-digit",
                      minute: "2-digit",
                    },
                  )}
                </SvgText>
              </G>
            ) : null}
            {chart.mealMarkers.map((marker) => (
              <G key={`meal-${marker.entry.id}`}>
                {chart.selectedMealMarker?.entry.id === marker.entry.id ? (
                  <Circle
                    cx={marker.x}
                    cy={marker.y}
                    r={10}
                    fill="rgba(249,115,22,0.16)"
                    stroke="#f97316"
                    strokeWidth={2}
                  />
                ) : null}
                <Circle
                  cx={marker.x}
                  cy={marker.y}
                  r={6}
                  fill="#f97316"
                  stroke="#ffffff"
                  strokeWidth={1.5}
                  onPress={() => onSelect?.({ type: "meal", entry: marker.entry })}
                />
              </G>
            ))}
            {chart.treatmentMarkers.map((marker) => (
              <G key={`treatment-${marker.entry.id}`}>
                {chart.selectedTreatmentMarker?.entry.id === marker.entry.id ? (
                  <Circle
                    cx={marker.x}
                    cy={marker.y}
                    r={10}
                    fill="rgba(139,92,246,0.16)"
                    stroke="#8b5cf6"
                    strokeWidth={2}
                  />
                ) : null}
                <Circle
                  cx={marker.x}
                  cy={marker.y}
                  r={6}
                  fill="#8b5cf6"
                  stroke="#ffffff"
                  strokeWidth={1.5}
                  onPress={() =>
                    onSelect?.({ type: "treatment", entry: marker.entry })
                  }
                />
              </G>
            ))}
          </G>
        </Svg>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: "100%",
  },
  legendRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginBottom: 10,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(127,127,127,0.08)",
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
  },
  legendBand: {
    width: 14,
    height: 8,
    borderRadius: 999,
  },
  legendText: {
    fontSize: 12,
    fontWeight: "600",
    opacity: 0.85,
  },
  chartKit: {
    paddingRight: 12,
  },
  chartSvg: {
    width: "100%",
  },
  empty: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
  },
});
