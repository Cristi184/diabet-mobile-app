/**
 * Subscription context — tracks paid/manual AI access and free-use counters.
 *
 * Free tier: 3 uses each for AI Chat and AI Meal Interpretation.
 * After that, a subscription (monthly or yearly) is required.
 * Android/Google Play Billing only via react-native-iap.
 */
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Platform } from "react-native";
import {
  endConnection,
  finishTransaction,
  initConnection,
  purchaseErrorListener,
  purchaseUpdatedListener,
  requestPurchase,
  type ProductPurchase,
  type PurchaseError,
} from "react-native-iap";

import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/auth";

// ---------------------------------------------------------------------------
// Product IDs — replace with your real Google Play subscription product IDs
// ---------------------------------------------------------------------------
export const AI_PRODUCT_MONTHLY = "com.crosty342.glucontrol.ai_monthly";
export const AI_PRODUCT_YEARLY = "com.crosty342.glucontrol.ai_yearly";
export const AI_SUBSCRIPTION_SKUS = [AI_PRODUCT_MONTHLY, AI_PRODUCT_YEARLY];

export const AI_FREE_USES_LIMIT = 3;

export type AiFeature = "ai_chat" | "ai_meal";
export type PaywallFeature = AiFeature | null;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
type SubscriptionRow = {
  is_subscribed: boolean;
  has_free_ai_access: boolean;
  subscription_expires_at: string | null;
  ai_chat_uses_count: number;
  ai_meal_uses_count: number;
};

type SubscriptionContextValue = {
  /** True when subscription data is loading from Supabase */
  loading: boolean;
  /** True if the user has an active, non-expired subscription */
  isSubscribed: boolean;
  /** Free uses remaining for AI Chat (0–3) */
  aiChatUsesLeft: number;
  /** Free uses remaining for AI Meal Interpretation (0–3) */
  aiMealUsesLeft: number;
  /** Paywall modal visibility */
  paywallVisible: boolean;
  /** Which feature triggered the paywall */
  paywallFeature: PaywallFeature;
  /** Open the paywall for a given feature */
  showPaywall: (feature: AiFeature) => void;
  /** Close the paywall */
  hidePaywall: () => void;
  /**
   * Call before executing an AI feature.
   * Returns true if the action is allowed (subscribed OR has free uses left).
   * If not allowed, it automatically opens the paywall and returns false.
   */
  checkAndConsume: (feature: AiFeature) => Promise<boolean>;
  /** Trigger a Google Play subscription purchase */
  purchaseSubscription: (productId: string) => Promise<void>;
  /** Restore previous purchases */
  restorePurchases: () => Promise<void>;
};

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------
const SubscriptionContext = createContext<SubscriptionContextValue | null>(null);

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------
export function SubscriptionProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user } = useAuth();

  const [loading, setLoading] = useState(true);
  const [row, setRow] = useState<SubscriptionRow | null>(null);
  const [paywallVisible, setPaywallVisible] = useState(false);
  const [paywallFeature, setPaywallFeature] = useState<PaywallFeature>(null);

  // Keep purchase listeners alive
  const purchaseUpdateSub = useRef<{ remove: () => void } | null>(null);
  const purchaseErrorSub = useRef<{ remove: () => void } | null>(null);

  // ---------------------------------------------------------------------------
  // Load subscription row from Supabase
  // ---------------------------------------------------------------------------
  const loadSubscription = useCallback(async (userId: string) => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("user_subscriptions")
        .select(
          "is_subscribed, has_free_ai_access, subscription_expires_at, ai_chat_uses_count, ai_meal_uses_count",
        )
        .eq("user_id", userId)
        .maybeSingle();

      if (error) {
        console.warn("[subscription] load error", error.message);
        setRow(null);
        return;
      }
      setRow(
        data ?? {
          is_subscribed: false,
          has_free_ai_access: false,
          subscription_expires_at: null,
          ai_chat_uses_count: 0,
          ai_meal_uses_count: 0,
        },
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user?.id) {
      setRow(null);
      setLoading(false);
      return;
    }
    void loadSubscription(user.id);
  }, [user?.id, loadSubscription]);

  // ---------------------------------------------------------------------------
  // IAP connection (Android only)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (Platform.OS !== "android") return;

    let connected = false;

    const connect = async () => {
      try {
        await initConnection();
        connected = true;
      } catch (e) {
        console.warn("[iap] initConnection failed", e);
      }
    };
    void connect();

    return () => {
      if (connected) {
        void endConnection();
      }
    };
  }, []);

  // ---------------------------------------------------------------------------
  // Purchase listeners
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (Platform.OS !== "android" || !user?.id) return;

    const userId = user.id;

    purchaseUpdateSub.current = purchaseUpdatedListener(
      async (purchase: ProductPurchase) => {
        const token = purchase.purchaseToken;
        const productId = purchase.productId;
        if (!token) return;

        try {
          // Verify with our Edge Function and persist
          const { data: sessionData } = await supabase.auth.getSession();
          const accessToken = sessionData.session?.access_token;
          if (!accessToken) return;

          const { error } = await supabase.functions.invoke(
            "app_adf262f319_verify_purchase",
            {
              body: { purchase_token: token, product_id: productId },
              headers: { Authorization: `Bearer ${accessToken}` },
            },
          );

          if (!error) {
            await finishTransaction({ purchase, isConsumable: false });
            await loadSubscription(userId);
          } else {
            console.warn("[iap] verify_purchase error", error);
          }
        } catch (e) {
          console.warn("[iap] purchaseUpdatedListener error", e);
        }
      },
    );

    purchaseErrorSub.current = purchaseErrorListener((error: PurchaseError) => {
      console.warn("[iap] purchase error", error.code, error.message);
    });

    return () => {
      purchaseUpdateSub.current?.remove();
      purchaseErrorSub.current?.remove();
    };
  }, [user?.id, loadSubscription]);

  // ---------------------------------------------------------------------------
  // Derived state
  // ---------------------------------------------------------------------------
  const isSubscribed = useMemo(() => {
    if (row?.has_free_ai_access) return true;
    if (!row?.is_subscribed) return false;
    if (!row.subscription_expires_at) return false;
    return new Date(row.subscription_expires_at) > new Date();
  }, [row]);

  const aiChatUsesLeft = useMemo(() => {
    if (isSubscribed) return Infinity;
    const used = row?.ai_chat_uses_count ?? 0;
    return Math.max(0, AI_FREE_USES_LIMIT - used);
  }, [isSubscribed, row]);

  const aiMealUsesLeft = useMemo(() => {
    if (isSubscribed) return Infinity;
    const used = row?.ai_meal_uses_count ?? 0;
    return Math.max(0, AI_FREE_USES_LIMIT - used);
  }, [isSubscribed, row]);

  // ---------------------------------------------------------------------------
  // Paywall controls
  // ---------------------------------------------------------------------------
  const showPaywall = useCallback((feature: AiFeature) => {
    setPaywallFeature(feature);
    setPaywallVisible(true);
  }, []);

  const hidePaywall = useCallback(() => {
    setPaywallVisible(false);
    setPaywallFeature(null);
  }, []);

  // ---------------------------------------------------------------------------
  // checkAndConsume — call before each AI action
  // ---------------------------------------------------------------------------
  const checkAndConsume = useCallback(
    async (feature: AiFeature): Promise<boolean> => {
      if (!user?.id) {
        showPaywall(feature);
        return false;
      }

      if (isSubscribed) return true;

      const usesLeft =
        feature === "ai_chat" ? aiChatUsesLeft : aiMealUsesLeft;

      if (usesLeft <= 0) {
        showPaywall(feature);
        return false;
      }

      // Optimistically decrement locally
      const countField =
        feature === "ai_chat" ? "ai_chat_uses_count" : "ai_meal_uses_count";
      const currentCount =
        feature === "ai_chat"
          ? (row?.ai_chat_uses_count ?? 0)
          : (row?.ai_meal_uses_count ?? 0);

      setRow((prev) =>
        prev
          ? { ...prev, [countField]: currentCount + 1 }
          : {
              is_subscribed: false,
              has_free_ai_access: false,
              subscription_expires_at: null,
              ai_chat_uses_count:
                feature === "ai_chat" ? 1 : 0,
              ai_meal_uses_count:
                feature === "ai_meal" ? 1 : 0,
            },
      );

      // Persist to Supabase (upsert — creates row if first use)
      await supabase.from("user_subscriptions").upsert(
        {
          user_id: user.id,
          [countField]: currentCount + 1,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" },
      );

      return true;
    },
    [user?.id, isSubscribed, aiChatUsesLeft, aiMealUsesLeft, row, showPaywall],
  );

  // ---------------------------------------------------------------------------
  // Purchase
  // ---------------------------------------------------------------------------
  const purchaseSubscription = useCallback(async (productId: string) => {
    if (Platform.OS !== "android") return;
    await requestPurchase({
      type: "subs",
      request: {
        android: {
          skus: [productId],
        },
      },
    });
  }, []);

  const restorePurchases = useCallback(async () => {
    if (!user?.id) return;
    // Re-load from DB — if a previous purchase was verified server-side it will show up
    await loadSubscription(user.id);
  }, [user?.id, loadSubscription]);

  // ---------------------------------------------------------------------------
  // Value
  // ---------------------------------------------------------------------------
  const value = useMemo<SubscriptionContextValue>(
    () => ({
      loading,
      isSubscribed,
      aiChatUsesLeft,
      aiMealUsesLeft,
      paywallVisible,
      paywallFeature,
      showPaywall,
      hidePaywall,
      checkAndConsume,
      purchaseSubscription,
      restorePurchases,
    }),
    [
      loading,
      isSubscribed,
      aiChatUsesLeft,
      aiMealUsesLeft,
      paywallVisible,
      paywallFeature,
      showPaywall,
      hidePaywall,
      checkAndConsume,
      purchaseSubscription,
      restorePurchases,
    ],
  );

  return (
    <SubscriptionContext.Provider value={value}>
      {children}
    </SubscriptionContext.Provider>
  );
}

export function useSubscription() {
  const ctx = useContext(SubscriptionContext);
  if (!ctx)
    throw new Error(
      "useSubscription must be used inside <SubscriptionProvider>.",
    );
  return ctx;
}
