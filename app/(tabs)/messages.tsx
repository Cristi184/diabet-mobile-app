import React, { useEffect, useMemo, useRef, useState } from "react";
import {
    FlatList,
    Keyboard,
    KeyboardAvoidingView,
    Platform,
    Pressable,
    StyleSheet,
    TextInput,
    View,
} from "react-native";

import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { Colors } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useAppStore } from "@/store/app-store";
import { formatDateTime } from "@/utils/datetime";
import { toastError, toastSuccess } from "@/utils/toast";

export default function MessagesScreen() {
  const {
    careTeam,
    doctorConversations,
    doctorUnreadCounts,
    loadDoctorConversation,
    sendDoctorMessage,
    markDoctorMessagesRead,
  } = useAppStore();
  const colorScheme = useColorScheme() ?? "light";
  const tint = Colors[colorScheme].tint;
  const insets = useSafeAreaInsets();

  const [text, setText] = useState("");
  const listRef = useRef<FlatList>(null);
  const [activeDoctorId, setActiveDoctorId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const doctors = useMemo(
    () => careTeam.filter((m) => m.role === "Doctor"),
    [careTeam],
  );

  const conversation = useMemo(() => {
    if (!activeDoctorId) return null;
    return (
      doctorConversations.find((c) => c.doctorId === activeDoctorId) ?? null
    );
  }, [activeDoctorId, doctorConversations]);

  const messages = useMemo(() => {
    const msgs = conversation?.messages ?? [];
    // Messenger-like: newest at bottom (with inverted list, provide newest-first)
    return [...msgs].sort((a, b) => b.timestamp - a.timestamp);
  }, [conversation]);

  const unreadByDoctor = useMemo(
    () => new Map(Object.entries(doctorUnreadCounts)),
    [doctorUnreadCounts],
  );

  useEffect(() => {
    if (!activeDoctorId) return;
    void loadDoctorConversation(activeDoctorId);
    void markDoctorMessagesRead(activeDoctorId);
  }, [activeDoctorId, loadDoctorConversation, markDoctorMessagesRead]);

  const canSend = text.trim().length > 0;

  useEffect(() => {
    // Inverted list: offset 0 == bottom. Keep it pinned when messages change.
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, [messages.length]);

  // Inbox view
  if (!activeDoctorId) {
    return (
      <View
        style={[
          styles.screen,
          { backgroundColor: Colors[colorScheme].background },
        ]}
      >
        <View
          style={[
            styles.header,
            {
              paddingTop: insets.top + 10,
              borderBottomColor: "rgba(127,127,127,0.18)",
            },
          ]}
        >
          <ThemedText type="subtitle">Mesaje</ThemedText>
          <ThemedText style={{ opacity: 0.75 }}>Alege doctorul</ThemedText>
        </View>

        <FlatList
          data={doctors}
          keyExtractor={(d) => d.id}
          contentContainerStyle={{ padding: 12 }}
          ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
          renderItem={({ item }) => {
            const unread = unreadByDoctor.get(item.id) ?? 0;
            return (
              <Pressable
                accessibilityRole="button"
                onPress={() => setActiveDoctorId(item.id)}
                style={({ pressed }) => [
                  styles.doctorRow,
                  {
                    borderColor: "rgba(127,127,127,0.25)",
                    backgroundColor: pressed
                      ? "rgba(127,127,127,0.10)"
                      : "rgba(127,127,127,0.06)",
                  },
                ]}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <ThemedText type="defaultSemiBold">{item.name}</ThemedText>
                  <ThemedText style={{ opacity: 0.75 }}>
                    {item.organization ?? "Doctor"}
                  </ThemedText>
                </View>
                {unread > 0 ? (
                  <View style={[styles.unreadBadge, { backgroundColor: tint }]}>
                    <ThemedText
                      style={{
                        color: "white",
                        fontWeight: "800",
                        fontSize: 14,
                      }}
                    >
                      {unread}
                    </ThemedText>
                  </View>
                ) : null}
              </Pressable>
            );
          }}
          ListEmptyComponent={
            <ThemedText style={{ opacity: 0.8 }}>
              Nu există doctori în „Echipa medicală”.
            </ThemedText>
          }
        />
      </View>
    );
  }

  return (
    <View
      style={[
        styles.screen,
        { backgroundColor: Colors[colorScheme].background },
      ]}
    >
      <View
        style={[
          styles.header,
          {
            paddingTop: insets.top + 10,
            borderBottomColor: "rgba(127,127,127,0.18)",
          },
        ]}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <View style={{ flex: 1 }}>
            <ThemedText type="subtitle">
              {conversation?.doctorName ?? "Doctor"}
            </ThemedText>
            <ThemedText style={{ opacity: 0.75 }}>Chat securizat</ThemedText>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => setActiveDoctorId(null)}
            hitSlop={10}
          >
            <ThemedText style={{ color: tint, fontWeight: "800" }}>
              Înapoi
            </ThemedText>
          </Pressable>
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={
          Platform.OS === "ios" ? Math.max(insets.top, 0) : 0
        }
      >
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(m) => m.id}
          inverted
          contentContainerStyle={{ padding: 12, paddingBottom: 12 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={
            Platform.OS === "ios" ? "interactive" : "on-drag"
          }
          maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
          ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
          renderItem={({ item }) => {
            const mine = item.from === "patient";
            return (
              <View
                style={[
                  styles.bubbleRow,
                  { justifyContent: mine ? "flex-end" : "flex-start" },
                ]}
              >
                <View
                  style={[
                    styles.bubble,
                    {
                      backgroundColor: mine ? tint : "rgba(127,127,127,0.12)",
                      borderColor: mine ? tint : "rgba(127,127,127,0.25)",
                    },
                  ]}
                >
                  <ThemedText
                    style={{ color: mine ? "white" : Colors[colorScheme].text }}
                  >
                    {item.text}
                  </ThemedText>
                  <ThemedText
                    style={{
                      marginTop: 6,
                      opacity: 0.7,
                      fontSize: 13,
                      lineHeight: 18,
                      color: mine
                        ? "rgba(255,255,255,0.9)"
                        : Colors[colorScheme].text,
                    }}
                  >
                    {formatDateTime(item.timestamp)}{" "}
                    {item.from === "doctor" && !item.read ? " · Necitit" : ""}
                  </ThemedText>
                </View>
              </View>
            );
          }}
          ListEmptyComponent={
            <ThemedText style={{ opacity: 0.8 }}>
              Nu există încă mesaje. Scrie primul mesaj mai jos.
            </ThemedText>
          }
          onContentSizeChange={() =>
            listRef.current?.scrollToOffset({ offset: 0, animated: false })
          }
        />

        <View
          style={[
            styles.composer,
            {
              // Keep input above gesture bar/home indicator without creating extra blank space.
              paddingBottom: 8,
              borderTopColor: "rgba(127,127,127,0.18)",
              backgroundColor: Colors[colorScheme].background,
            },
          ]}
        >
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Scrie mesaj…"
            placeholderTextColor="rgba(127,127,127,0.7)"
            style={[
              styles.input,
              {
                color: Colors[colorScheme].text,
                borderColor: "rgba(127,127,127,0.25)",
              },
            ]}
            multiline
          />
          <Pressable
            accessibilityRole="button"
            disabled={!canSend || sending}
            onPress={() => {
              if (!activeDoctorId) return;
              (async () => {
                try {
                  setSending(true);
                  Keyboard.dismiss();
                  await sendDoctorMessage(activeDoctorId, text);
                  setText("");
                  toastSuccess("Mesaj trimis.");
                } catch (e: any) {
                  toastError(e?.message || "Nu s-a putut trimite mesajul.");
                } finally {
                  setSending(false);
                }
              })();
            }}
            style={({ pressed }) => [
              styles.sendButton,
              {
                backgroundColor: tint,
                opacity: canSend && !sending ? (pressed ? 0.85 : 1) : 0.5,
              },
            ]}
          >
            <ThemedText style={styles.sendButtonText}>
              {sending ? "Se trimite…" : "Trimite"}
            </ThemedText>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  doctorRow: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 14,
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  unreadBadge: {
    minWidth: 30,
    height: 30,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    fontSize: 16,
    minHeight: 48,
    maxHeight: 120,
    flex: 1,
  },
  bubbleRow: {
    flexDirection: "row",
  },
  bubble: {
    maxWidth: "90%",
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  composer: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    alignItems: "flex-end",
  },
  sendButton: {
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 48,
    justifyContent: "center",
  },
  sendButtonText: {
    color: "white",
    fontWeight: "800",
  },
});
