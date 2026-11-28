import {
    DarkTheme,
    DefaultTheme,
    ThemeProvider,
} from "@react-navigation/native";
import { router, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import "react-native-reanimated";

import { RecoveryNavigation } from "@/components/recovery-navigation";
import { AuthProvider } from "@/contexts/auth";
import { SubscriptionProvider } from "@/contexts/subscription";
import { PaywallModal } from "@/components/paywall-modal";
import { useColorScheme } from "@/hooks/use-color-scheme";
import {
    addNotificationHrefListener,
    cancelMorningReminder,
    ensureNotificationsReady,
    getNotificationPrefs,
    scheduleMorningReminder,
} from "@/lib/notifications";
import { addSimpleraNotificationDebugListener } from "@/lib/simplera-listener";
import { AppStoreProvider } from "@/store/app-store";

export default function RootLayout() {
  const colorScheme = useColorScheme();

  useEffect(() => {
    // Setup notifications + deep-link routing from notifications.
    void ensureNotificationsReady();

    // Keep morning reminder scheduled according to user prefs.
    void (async () => {
      try {
        const prefs = await getNotificationPrefs();
        if (prefs.morningEnabled)
          await scheduleMorningReminder(prefs.morningHour, prefs.morningMinute);
        else await cancelMorningReminder();
      } catch {
        // ignore
      }
    })();

    let sub: { remove: () => void } | null = null;
    const simpleraSub = addSimpleraNotificationDebugListener();
    void (async () => {
      sub = await addNotificationHrefListener((href) => {
        try {
          router.push(href as any);
        } catch {
          // ignore
        }
      });
    })();

    return () => {
      try {
        simpleraSub.remove();
        sub?.remove();
      } catch {
        // ignore
      }
    };
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider value={colorScheme === "dark" ? DarkTheme : DefaultTheme}>
        <AuthProvider>
          <AppStoreProvider>
            <SubscriptionProvider>
              <RecoveryNavigation>
              <Stack screenOptions={{ headerShown: false }}>
                <Stack.Screen name="index" />
                <Stack.Screen name="(tabs)" />
                <Stack.Screen
                  name="modal"
                  options={{ presentation: "modal", title: "Modal" }}
                />
              </Stack>
              </RecoveryNavigation>
              <PaywallModal />
              <StatusBar style="auto" />
            </SubscriptionProvider>
          </AppStoreProvider>
        </AuthProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
