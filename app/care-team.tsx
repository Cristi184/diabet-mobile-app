import React, { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Share, StyleSheet, TouchableOpacity, View } from 'react-native';

import { router } from 'expo-router';

import ParallaxScrollView from '@/components/parallax-scroll-view';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Colors } from '@/constants/theme';
import { useAuth } from '@/contexts/auth';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { inviteCodeAPI, type InviteCodeRow } from '@/lib/api';
import { useAppStore } from '@/store/app-store';
import { toastError, toastSuccess } from '@/utils/toast';

export default function CareTeamScreen() {
  const { careTeam, removeCareTeamRelation } = useAppStore();
  const { user } = useAuth();
  const colorScheme = useColorScheme() ?? 'light';
  const tint = Colors[colorScheme].tint;

  const [invite, setInvite] = useState<InviteCodeRow | null>(null);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteCopied, setInviteCopied] = useState(false);

  const inviteExpiresLabel = useMemo(() => {
    if (!invite?.expires_at) return null;
    const d = new Date(invite.expires_at);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString('ro-RO');
  }, [invite?.expires_at]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!user?.id) {
        setInvite(null);
        return;
      }
      try {
        const codes = await inviteCodeAPI.getAllForPatient(user.id);
        if (cancelled) return;
        const now = Date.now();
        const valid = codes.find((c) => !c.used && new Date(c.expires_at).getTime() > now) ?? null;
        setInvite(valid);
      } catch {
        // ignore (RLS / table not deployed yet)
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const generateInviteCode = async () => {
    if (!user?.id) {
      toastError('Trebuie să fii autentificat.');
      return;
    }
    setInviteLoading(true);
    setInviteCopied(false);
    try {
      const created = await inviteCodeAPI.generate();
      setInvite(created);
      toastSuccess('Cod de invitație generat.');
    } catch (e: any) {
      toastError(e?.message || 'Nu s-a putut genera codul de invitație.');
    } finally {
      setInviteLoading(false);
    }
  };

  const copyInviteCode = async () => {
    if (!invite?.code) return;
    // Avoid expo-clipboard native module issues; code is selectable, user can long-press to copy.
    setInviteCopied(true);
    toastSuccess('Ține apăsat pe cod și apasă Copy.');
    setTimeout(() => setInviteCopied(false), 1200);
  };

  const shareInviteCode = async () => {
    if (!invite?.code) return;
    try {
      await Share.share({ message: `Cod de invitație Glucontrol: ${invite.code}` });
    } catch {
      // ignore
    }
  };

  const confirmRemove = (member: (typeof careTeam)[number]) => {
    Alert.alert(
      'Ștergi conexiunea?',
      `Vrei să ștergi conexiunea cu ${member.name}?`,
      [
        { text: 'Anulează', style: 'cancel' },
        {
          text: 'Șterge',
          style: 'destructive',
          onPress: () => {
            (async () => {
              try {
                await removeCareTeamRelation(member.relationId);
                toastSuccess('Conexiune ștearsă.');
              } catch (e: any) {
                toastError(e?.message || 'Nu s-a putut șterge conexiunea.');
              }
            })();
          },
        },
      ]
    );
  };

  return (
    <ParallaxScrollView
      headerBackgroundColor={{ light: '#F8F7FF', dark: '#14122A' }}
      headerImage={
        <View style={styles.header}>
          <View style={styles.headerRow}>
            <IconSymbol size={44} name="person.2.fill" color={tint} />
            <View style={{ flex: 1 }}>
              <ThemedText type="title">Echipa medicală</ThemedText>
              <ThemedText style={{ opacity: 0.8 }}>Contacte</ThemedText>
            </View>
          </View>
        </View>
      }>
      <ThemedView style={styles.card}>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => router.back()}
          style={[styles.secondaryButton, { borderColor: tint }]}>
          <ThemedText style={[styles.secondaryButtonText, { color: tint }]}>Înapoi</ThemedText>
        </TouchableOpacity>
      </ThemedView>

      <ThemedView style={styles.card}>
        <ThemedText type="subtitle">Cod de invitație</ThemedText>

        {invite?.code ? (
          <View style={{ gap: 10 }}>
            <View style={styles.inviteRow}>
              <View style={styles.inviteCodeBox}>
                <ThemedText style={styles.inviteCodeText} selectable>
                  {invite.code}
                </ThemedText>
              </View>

              <TouchableOpacity
                accessibilityRole="button"
                onPress={copyInviteCode}
                style={[styles.iconButton, { borderColor: 'rgba(127,127,127,0.25)' }]}>
                <ThemedText style={{ fontWeight: '800' }}>{inviteCopied ? 'OK' : 'Cop.'}</ThemedText>
              </TouchableOpacity>
            </View>

            {inviteExpiresLabel ? (
              <ThemedText style={{ opacity: 0.75 }}>Expiră: {inviteExpiresLabel}</ThemedText>
            ) : null}
            <ThemedText style={{ opacity: 0.8 }}>
              Trimite codul medicului/nutriționistului sau unui membru al familiei ca să primească acces la datele tale.
            </ThemedText>

            <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
              <TouchableOpacity
                accessibilityRole="button"
                disabled={inviteLoading}
                onPress={generateInviteCode}
                style={[
                  styles.secondaryButton,
                  { borderColor: tint, opacity: inviteLoading ? 0.6 : 1, flexGrow: 1 },
                ]}>
                <ThemedText style={[styles.secondaryButtonText, { color: tint }]}>
                  {inviteLoading ? 'Se generează…' : 'Generează alt cod'}
                </ThemedText>
              </TouchableOpacity>

              <TouchableOpacity
                accessibilityRole="button"
                onPress={shareInviteCode}
                style={[styles.secondaryButton, { borderColor: tint, flexGrow: 1 }]}>
                <ThemedText style={[styles.secondaryButtonText, { color: tint }]}>Distribuie</ThemedText>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            <ThemedText style={{ opacity: 0.8 }}>
              Generează un cod pe care îl dai medicului/nutriționistului sau unui membru al familiei.
            </ThemedText>
            <TouchableOpacity
              accessibilityRole="button"
              disabled={inviteLoading}
              onPress={generateInviteCode}
              style={[styles.secondaryButton, { borderColor: tint, opacity: inviteLoading ? 0.6 : 1 }]}>
              <ThemedText style={[styles.secondaryButtonText, { color: tint }]}>
                {inviteLoading ? 'Se generează…' : 'Generează cod de invitație'}
              </ThemedText>
            </TouchableOpacity>
          </View>
        )}
      </ThemedView>

      <ThemedView style={styles.card}>
        <ThemedText type="subtitle">Membri</ThemedText>
        {careTeam.length === 0 ? (
          <ThemedText style={{ opacity: 0.8 }}>Nu există încă echipă medicală.</ThemedText>
        ) : (
          <FlatList
            data={careTeam}
            keyExtractor={(m) => m.id}
            scrollEnabled={false}
            ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
            renderItem={({ item }) => (
              <View style={styles.memberCard}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <ThemedText type="defaultSemiBold">{item.name}</ThemedText>
                    <ThemedText style={{ opacity: 0.75 }}>{item.role}</ThemedText>
                    {item.organization ? (
                      <ThemedText style={{ opacity: 0.75 }}>{item.organization}</ThemedText>
                    ) : null}
                    {item.email ? <ThemedText style={{ opacity: 0.85 }}>Email: {item.email}</ThemedText> : null}
                    {item.phone ? <ThemedText style={{ opacity: 0.85 }}>Telefon: {item.phone}</ThemedText> : null}
                  </View>

                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => confirmRemove(item)}
                    style={[styles.deleteButton, { borderColor: 'rgba(239, 68, 68, 0.45)' }]}>
                    <ThemedText style={{ color: '#ef4444', fontWeight: '900' }}>Șterge</ThemedText>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          />
        )}
      </ThemedView>
    </ParallaxScrollView>
  );
}

const styles = StyleSheet.create({
  header: {
    flex: 1,
    padding: 24,
    justifyContent: 'flex-end',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  card: {
    borderRadius: 16,
    padding: 16,
    gap: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(127,127,127,0.25)',
  },
  memberCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(127,127,127,0.25)',
    borderRadius: 14,
    padding: 12,
    gap: 2,
  },
  secondaryButton: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
  },
  secondaryButtonText: {
    fontWeight: '800',
  },
  inviteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  inviteCodeBox: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(127,127,127,0.25)',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inviteCodeText: {
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: 2,
  },
  iconButton: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    minWidth: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteButton: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});


