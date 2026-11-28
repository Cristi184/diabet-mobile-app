import { Redirect, Tabs } from 'expo-router';
import React from 'react';

import { useAuth } from '@/contexts/auth';
import { HapticTab } from '@/components/haptic-tab';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAppStore } from '@/store/app-store';

export default function TabLayout() {
  const { initializing, session, recovery } = useAuth();
  const colorScheme = useColorScheme();
  const { careTeam, unreadDoctorMessages } = useAppStore();
  const hasDoctorConnection = careTeam.some((member) => member.role === 'Doctor');

  if (initializing) return null;
  if (recovery.phase !== "idle") return <Redirect href="/recover-password" />;
  if (!session) return <Redirect href="/(auth)/login" />;

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: Colors[colorScheme ?? 'light'].tint,
        headerShown: false,
        tabBarButton: HapticTab,
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Acasă',
          tabBarIcon: ({ color }) => <IconSymbol size={28} name="house.fill" color={color} />,
        }}
      />
      <Tabs.Screen
        name="logs"
        options={{
          title: 'Jurnale',
          tabBarIcon: ({ color }) => <IconSymbol size={28} name="list.bullet" color={color} />,
        }}
      />
      <Tabs.Screen
        name="messages"
        options={{
          href: hasDoctorConnection || unreadDoctorMessages > 0 ? undefined : null,
          title: 'Mesaje',
          tabBarIcon: ({ color }) => (
            <IconSymbol size={28} name="bubble.left.and.bubble.right.fill" color={color} />
          ),
          tabBarBadge: unreadDoctorMessages > 0 ? unreadDoctorMessages : undefined,
        }}
      />
      <Tabs.Screen
        name="ai-chat"
        options={{
          title: 'AI',
          tabBarIcon: ({ color }) => <IconSymbol size={28} name="sparkles" color={color} />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Setări',
          tabBarIcon: ({ color }) => <IconSymbol size={28} name="gearshape.fill" color={color} />,
        }}
      />
    </Tabs>
  );
}
