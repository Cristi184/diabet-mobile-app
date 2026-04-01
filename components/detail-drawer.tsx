import React, { useEffect, useMemo, useRef } from "react";
import {
    Animated,
    Modal,
    Pressable,
    ScrollView,
    StyleSheet,
    View,
    useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { Colors } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";

export function DetailDrawer({
  open,
  title,
  onClose,
  children,
  backdropColorLight = "rgba(15, 23, 42, 0.18)",
  backdropColorDark = "rgba(15, 23, 42, 0.55)",
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  backdropColorLight?: string;
  backdropColorDark?: string;
}) {
  const colorScheme = useColorScheme() ?? "light";
  const theme = Colors[colorScheme];
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const translateY = useRef(new Animated.Value(height)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (open) {
      translateY.setValue(height);
      backdropOpacity.setValue(0);
      Animated.parallel([
        Animated.timing(backdropOpacity, {
          toValue: 1,
          duration: 160,
          useNativeDriver: true,
        }),
        Animated.spring(translateY, {
          toValue: 0,
          useNativeDriver: true,
          damping: 22,
          stiffness: 220,
        }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(backdropOpacity, {
          toValue: 0,
          duration: 140,
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: height,
          duration: 160,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [open, height, translateY, backdropOpacity]);

  // Keep a stable background for the sheet in light/dark
  const sheetBg = useMemo(
    () => (colorScheme === "dark" ? "#0b1220" : "#ffffff"),
    [colorScheme],
  );

  return (
    <Modal
      visible={open}
      transparent
      animationType="none"
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        <Pressable
          accessibilityRole="button"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        >
          <Animated.View
            style={[
              styles.backdrop,
              {
                opacity: backdropOpacity,
                backgroundColor:
                  colorScheme === "dark"
                    ? backdropColorDark
                    : backdropColorLight,
              },
            ]}
          />
        </Pressable>

        <Animated.View
          style={[
            styles.sheet,
            {
              transform: [{ translateY }],
              backgroundColor: sheetBg,
              paddingBottom: styles.sheet.paddingBottom + (insets?.bottom ?? 0),
            },
          ]}
        >
          <View style={styles.handle} />
          <View style={styles.headerRow}>
            <ThemedText type="defaultSemiBold" style={styles.title}>
              {title}
            </ThemedText>
            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              style={styles.closeBtn}
              hitSlop={12}
            >
              <ThemedText style={{ color: theme.tint, fontWeight: "800" }}>
                Închide
              </ThemedText>
            </Pressable>
          </View>

          <ScrollView
            style={[styles.scrollView, { maxHeight: height * 0.7 }]}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.content}>{children}</View>
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: "flex-end",
  },
  backdrop: {
    flex: 1,
    opacity: 0.45,
  },
  sheet: {
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(127,127,127,0.25)",
  },
  handle: {
    alignSelf: "center",
    width: 46,
    height: 5,
    borderRadius: 999,
    backgroundColor: "rgba(127,127,127,0.35)",
    marginBottom: 10,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingBottom: 10,
  },
  title: {
    flex: 1,
  },
  closeBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  scrollView: {},
  scrollContent: {
    paddingBottom: 16,
  },
  content: {
    gap: 8,
  },
});
