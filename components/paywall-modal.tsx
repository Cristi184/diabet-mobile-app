/**
 * PaywallModal — shown when a user without an active subscription tries to
 * use an AI feature. Displays monthly/yearly plans and triggers Google Play
 * Billing via react-native-iap.
 *
 * Android only. On other platforms the modal simply won't render.
 */
import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import {
  fetchProducts,
  type ProductSubscription,
} from "react-native-iap";

import { ThemedText } from "@/components/themed-text";
import { Colors } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import {
  AI_FREE_USES_LIMIT,
  AI_PRODUCT_MONTHLY,
  AI_PRODUCT_YEARLY,
  AI_SUBSCRIPTION_SKUS,
  useSubscription,
} from "@/contexts/subscription";

const FEATURE_LABELS: Record<string, string> = {
  ai_chat: "Chat AI",
  ai_meal: "Interpretare AI mese",
};

export function PaywallModal() {
  if (Platform.OS !== "android") return null;

  return <PaywallModalInner />;
}

function PaywallModalInner() {
  const colorScheme = useColorScheme() ?? "light";
  const {
    paywallVisible,
    paywallFeature,
    hidePaywall,
    aiChatUsesLeft,
    aiMealUsesLeft,
    purchaseSubscription,
    restorePurchases,
  } = useSubscription();

  const [products, setProducts] = useState<ProductSubscription[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [purchasing, setPurchasing] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);

  const bg = Colors[colorScheme].background;
  const text = Colors[colorScheme].text;
  const tint = Colors[colorScheme].tint;
  const purple = colorScheme === "dark" ? "#a855f7" : "#7c3aed";

  const usesLeft =
    paywallFeature === "ai_chat" ? aiChatUsesLeft : aiMealUsesLeft;
  const featureLabel = paywallFeature
    ? (FEATURE_LABELS[paywallFeature] ?? paywallFeature)
    : "";

  // Load product info from Google Play when modal opens
  useEffect(() => {
    if (!paywallVisible) return;

    let cancelled = false;
    setLoadingProducts(true);

    fetchProducts({ skus: AI_SUBSCRIPTION_SKUS, type: "subs" })
      .then((subs) => {
        if (!cancelled) {
          setProducts((subs ?? []) as ProductSubscription[]);
        }
      })
      .catch(() => {
        if (!cancelled) setProducts([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingProducts(false);
      });

    return () => {
      cancelled = true;
    };
  }, [paywallVisible]);

  const handlePurchase = useCallback(
    async (productId: string) => {
      setPurchasing(productId);
      try {
        await purchaseSubscription(productId);
        // Modal will close automatically once purchaseUpdatedListener fires
        // and subscription is verified + loaded.
      } catch (e) {
        console.warn("[paywall] purchase error", e);
      } finally {
        setPurchasing(null);
      }
    },
    [purchaseSubscription],
  );

  const handleRestore = useCallback(async () => {
    setRestoring(true);
    try {
      await restorePurchases();
      hidePaywall();
    } finally {
      setRestoring(false);
    }
  }, [restorePurchases, hidePaywall]);

  const getProductLabel = (productId: string) => {
    const found = products.find((p) => p.productId === productId);
    if (found) {
      // Use localizedPrice when available
      const price =
        (found as any).localizedPrice ??
        (found as any).price ??
        null;
      if (price) {
        const label =
          productId === AI_PRODUCT_MONTHLY ? "Lunar" : "Anual";
        const badge =
          productId === AI_PRODUCT_YEARLY ? " · -17%" : "";
        return `${label} — ${price}${badge}`;
      }
    }
    // Fallback placeholders
    if (productId === AI_PRODUCT_MONTHLY) return "Lunar — 9,99 RON/lună";
    if (productId === AI_PRODUCT_YEARLY) return "Anual — 99,99 RON/an · -17%";
    return productId;
  };

  return (
    <Modal
      visible={paywallVisible}
      transparent
      animationType="slide"
      onRequestClose={hidePaywall}
    >
      <View style={styles.overlay}>
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: bg,
              borderColor:
                colorScheme === "dark"
                  ? "rgba(255,255,255,0.1)"
                  : "rgba(0,0,0,0.08)",
            },
          ]}
        >
          {/* Header */}
          <View style={styles.headerRow}>
            <View style={[styles.iconBadge, { backgroundColor: purple }]}>
              <ThemedText style={styles.iconText}>✦</ThemedText>
            </View>
            <TouchableOpacity
              onPress={hidePaywall}
              accessibilityLabel="Închide"
              hitSlop={12}
            >
              <ThemedText style={{ color: text, opacity: 0.5, fontSize: 20 }}>
                ✕
              </ThemedText>
            </TouchableOpacity>
          </View>

          <ThemedText type="subtitle" style={{ marginBottom: 6 }}>
            Glucontrol AI
          </ThemedText>

          <ThemedText style={[styles.body, { color: text, opacity: 0.75 }]}>
            {usesLeft > 0
              ? `Ai folosit toate cele ${AI_FREE_USES_LIMIT} utilizări gratuite pentru ${featureLabel}. Abonează-te pentru acces nelimitat.`
              : `Acces nelimitat la ${featureLabel} și toate funcțiile AI ale aplicației.`}
          </ThemedText>

          {/* Feature list */}
          <View style={styles.featureList}>
            {[
              "Chat AI nelimitat cu context glucoză",
              "Interpretare AI mese nelimitată",
              "Analiză poze și estimare carbohidrați",
            ].map((f) => (
              <View key={f} style={styles.featureRow}>
                <ThemedText style={{ color: purple, fontWeight: "700" }}>
                  ✓{"  "}
                </ThemedText>
                <ThemedText style={{ color: text, flex: 1 }}>{f}</ThemedText>
              </View>
            ))}
          </View>

          {/* Plan buttons */}
          {loadingProducts ? (
            <ActivityIndicator color={purple} style={{ marginVertical: 16 }} />
          ) : (
            <View style={styles.planRow}>
              {[AI_PRODUCT_MONTHLY, AI_PRODUCT_YEARLY].map((pid) => {
                const isYearly = pid === AI_PRODUCT_YEARLY;
                const isBuying = purchasing === pid;
                return (
                  <Pressable
                    key={pid}
                    onPress={() => handlePurchase(pid)}
                    disabled={!!purchasing || restoring}
                    style={({ pressed }) => [
                      styles.planButton,
                      {
                        backgroundColor: isYearly ? purple : "transparent",
                        borderColor: isYearly
                          ? purple
                          : colorScheme === "dark"
                            ? "rgba(255,255,255,0.2)"
                            : "rgba(0,0,0,0.15)",
                        opacity:
                          !!purchasing && !isBuying ? 0.5 : pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    {isBuying ? (
                      <ActivityIndicator
                        color={isYearly ? "white" : purple}
                        size="small"
                      />
                    ) : (
                      <ThemedText
                        style={[
                          styles.planButtonText,
                          { color: isYearly ? "white" : text },
                        ]}
                      >
                        {getProductLabel(pid)}
                      </ThemedText>
                    )}
                  </Pressable>
                );
              })}
            </View>
          )}

          {/* Restore */}
          <TouchableOpacity
            onPress={handleRestore}
            disabled={restoring || !!purchasing}
            style={styles.restoreButton}
          >
            {restoring ? (
              <ActivityIndicator color={tint} size="small" />
            ) : (
              <ThemedText style={{ color: tint, fontSize: 14 }}>
                Restaurează abonamentul
              </ThemedText>
            )}
          </TouchableOpacity>

          <ThemedText
            style={[styles.disclaimer, { color: text, opacity: 0.45 }]}
          >
            Abonamentul se reînnoiește automat. Poți anula oricând din Google
            Play.
          </ThemedText>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 36,
    gap: 12,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  iconBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  iconText: {
    color: "white",
    fontSize: 18,
    fontWeight: "700",
  },
  body: {
    lineHeight: 22,
  },
  featureList: {
    gap: 8,
    marginVertical: 4,
  },
  featureRow: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  planRow: {
    gap: 10,
    marginTop: 4,
  },
  planButton: {
    borderWidth: 1.5,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: "center",
    minHeight: 52,
    justifyContent: "center",
  },
  planButtonText: {
    fontSize: 15,
    fontWeight: "700",
  },
  restoreButton: {
    alignItems: "center",
    paddingVertical: 8,
  },
  disclaimer: {
    fontSize: 12,
    lineHeight: 17,
    textAlign: "center",
  },
});
