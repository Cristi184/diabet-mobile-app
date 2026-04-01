import React, { useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { Colors } from "@/constants/theme";
import { useSubscription } from "@/contexts/subscription";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useAppStore } from "@/store/app-store";
import { formatDateTime } from "@/utils/datetime";
import { toastError, toastSuccess } from "@/utils/toast";

const PROMPT_SUGGESTIONS = [
  "Analizează ultimele 24h și spune-mi ce observi.",
  "Care sunt tiparele cele mai importante de azi?",
  "Ce ar trebui să urmăresc în următoarele ore?",
  "Explică ultima glicemie pe înțelesul meu.",
] as const;

export default function AIChatScreen() {
  const {
    aiMessages,
    aiHasMore,
    aiLoadingMore,
    loadMoreAiMessages,
    sendAiMessage,
  } = useAppStore();
  const colorScheme = useColorScheme() ?? "light";
  const tint = Colors[colorScheme].tint;
  const insets = useSafeAreaInsets();
  const { checkAndConsume, aiChatUsesLeft, isSubscribed } = useSubscription();

  const [text, setText] = useState("");
  const [attachedImageUri, setAttachedImageUri] = useState<string | null>(null);
  const listRef = useRef<FlatList>(null);
  const [sending, setSending] = useState(false);
  const [sendingHint, setSendingHint] = useState<string | null>(null);

  const pickImage = async (useCamera: boolean) => {
    if (useCamera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        toastError("Permisiune cameră refuzată.");
        return;
      }
      const result = await ImagePicker.launchCameraAsync({ quality: 0.8 });
      if (!result.canceled && result.assets[0]?.uri)
        setAttachedImageUri(result.assets[0].uri);
    } else {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        toastError("Permisiune galerie refuzată.");
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: "images",
        allowsMultipleSelection: false,
        quality: 0.8,
      });
      if (!result.canceled && result.assets[0]?.uri)
        setAttachedImageUri(result.assets[0].uri);
    }
  };

  const showAttachOptions = () => {
    Alert.alert("Alege poza", "Trimite o poză în chat cu AI", [
      { text: "Anulare", style: "cancel" },
      { text: "Galerie", onPress: () => pickImage(false) },
      { text: "Cameră", onPress: () => pickImage(true) },
    ]);
  };

  // Messenger-like: newest at bottom (with inverted list, provide newest-first)
  const messages = useMemo(
    () => [...aiMessages].sort((a, b) => b.timestamp - a.timestamp),
    [aiMessages],
  );
  const canSend = text.trim().length > 0 || !!attachedImageUri;
  const helperSuggestions = useMemo(() => {
    if (attachedImageUri) {
      return [
        "Analizează poza și spune-mi ce impact poate avea asupra glicemiei.",
        "Estimează carbohidrații și porția din imagine.",
      ] as const;
    }
    return PROMPT_SUGGESTIONS;
  }, [attachedImageUri]);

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
        <ThemedText type="subtitle">Chat AI</ThemedText>
        <ThemedText style={{ opacity: 0.75 }}>
          Asistent pentru glucoză, mese și tratamente
        </ThemedText>
        {!isSubscribed && (
          <ThemedText style={{ fontSize: 13, opacity: 0.6, marginTop: 2 }}>
            {aiChatUsesLeft > 0
              ? `${aiChatUsesLeft} utilizări gratuite rămase`
              : "Utilizări gratuite epuizate · Abonează-te"}
          </ThemedText>
        )}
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
          // Messenger-like: only auto-stick to bottom when you're already near it.
          maintainVisibleContentPosition={{
            minIndexForVisible: 0,
            autoscrollToTopThreshold: 80,
          }}
          ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
          onEndReached={() => {
            if (aiLoadingMore || !aiHasMore) return;
            void loadMoreAiMessages();
          }}
          onEndReachedThreshold={0.2}
          renderItem={({ item }) => {
            const mine = item.role === "user";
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
                    {formatDateTime(item.timestamp)}
                  </ThemedText>
                </View>
              </View>
            );
          }}
          ListEmptyComponent={
            <View
              style={[
                styles.emptyState,
                {
                  borderColor: "rgba(127,127,127,0.18)",
                  backgroundColor:
                    colorScheme === "dark"
                      ? "rgba(255,255,255,0.04)"
                      : "rgba(0,0,0,0.03)",
                },
              ]}
            >
              <ThemedText type="defaultSemiBold">
                Începe o conversație utilă
              </ThemedText>
              <ThemedText style={{ opacity: 0.8, lineHeight: 20 }}>
                Poți cere explicații despre glicemii, mese, tratamente sau poți
                trimite o poză pentru analiză.
              </ThemedText>
              <View style={styles.suggestionWrap}>
                {PROMPT_SUGGESTIONS.slice(0, 3).map((prompt) => (
                  <TouchableOpacity
                    key={prompt}
                    accessibilityRole="button"
                    onPress={() => setText(prompt)}
                    style={[
                      styles.suggestionChip,
                      { borderColor: "rgba(127,127,127,0.25)" },
                    ]}
                  >
                    <ThemedText style={styles.suggestionChipText}>
                      {prompt}
                    </ThemedText>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          }
          ListFooterComponent={
            aiLoadingMore ? (
              <ThemedText
                style={{
                  opacity: 0.65,
                  textAlign: "center",
                  paddingVertical: 8,
                }}
              >
                Se încarcă…
              </ThemedText>
            ) : aiHasMore ? (
              <ThemedText
                style={{
                  opacity: 0.65,
                  textAlign: "center",
                  paddingVertical: 8,
                }}
              >
                Trage în sus pentru mesaje mai vechi
              </ThemedText>
            ) : sending ? (
              <View style={styles.typingRow}>
                <View
                  style={[
                    styles.typingBubble,
                    {
                      backgroundColor: "rgba(127,127,127,0.12)",
                      borderColor: "rgba(127,127,127,0.25)",
                    },
                  ]}
                >
                  <ActivityIndicator size="small" color={tint} />
                  <ThemedText style={{ opacity: 0.8 }}>
                    AI analizează contextul…
                  </ThemedText>
                </View>
              </View>
            ) : null
          }
        />

        <View
          style={[
            styles.composer,
            {
              paddingBottom: 8,
              borderTopColor: "rgba(127,127,127,0.18)",
              backgroundColor: Colors[colorScheme].background,
            },
          ]}
        >
          {!sending ? (
            <View style={styles.suggestionWrap}>
              {helperSuggestions.map((prompt) => (
                <TouchableOpacity
                  key={prompt}
                  accessibilityRole="button"
                  onPress={() => setText(prompt)}
                  style={[
                    styles.suggestionChip,
                    {
                      borderColor: "rgba(127,127,127,0.22)",
                      backgroundColor:
                        colorScheme === "dark"
                          ? "rgba(255,255,255,0.04)"
                          : "rgba(0,0,0,0.025)",
                    },
                  ]}
                >
                  <ThemedText style={styles.suggestionChipText}>
                    {prompt}
                  </ThemedText>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
          {sendingHint ? (
            <View
              style={[
                styles.sendingHint,
                {
                  borderColor: "rgba(127,127,127,0.18)",
                  backgroundColor:
                    colorScheme === "dark"
                      ? "rgba(255,255,255,0.04)"
                      : "rgba(0,0,0,0.03)",
                },
              ]}
            >
              <ActivityIndicator size="small" color={tint} />
              <ThemedText style={{ opacity: 0.82, flex: 1 }}>
                {sendingHint}
              </ThemedText>
            </View>
          ) : null}
          {attachedImageUri ? (
            <View style={styles.previewRow}>
              <Image
                source={{ uri: attachedImageUri }}
                style={styles.previewImage}
                contentFit="cover"
              />
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Elimină poza"
                onPress={() => setAttachedImageUri(null)}
                style={[
                  styles.previewRemove,
                  { backgroundColor: Colors[colorScheme].background },
                ]}
              >
                <IconSymbol size={18} name="trash.fill" color="#b91c1c" />
              </TouchableOpacity>
            </View>
          ) : null}
          <View style={styles.composerRow}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Atașează poză (galerie sau cameră)"
              onPress={showAttachOptions}
              style={[
                styles.attachButton,
                {
                  borderColor: "rgba(127,127,127,0.25)",
                  backgroundColor:
                    colorScheme === "dark"
                      ? "rgba(255,255,255,0.06)"
                      : "rgba(0,0,0,0.04)",
                },
              ]}
            >
              <IconSymbol size={24} name="photo.fill" color={tint} />
            </TouchableOpacity>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Mesaj sau poza"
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
                (async () => {
                  const allowed = await checkAndConsume("ai_chat");
                  if (!allowed) return;

                  const messageText = text.trim();
                  const imageUri = attachedImageUri;
                  const hasImage = !!imageUri;
                  try {
                    setSending(true);
                    setSendingHint(
                      hasImage
                        ? "Analizez poza si istoricul recent..."
                        : "Analizez glicemiile, mesele si tratamentele recente...",
                    );
                    Keyboard.dismiss();
                    await sendAiMessage(text, imageUri ?? undefined);
                    setText("");
                    setAttachedImageUri(null);
                    toastSuccess("Trimis.");
                  } catch (e: any) {
                    if (messageText) setText(messageText);
                    if (imageUri) setAttachedImageUri(imageUri);
                    toastError(e?.message || "Nu s-a putut trimite mesajul.");
                  } finally {
                    setSending(false);
                    setSendingHint(null);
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
  emptyState: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    gap: 12,
  },
  suggestionWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  suggestionChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  suggestionChipText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "600",
  },
  typingRow: {
    flexDirection: "row",
    justifyContent: "flex-start",
    paddingVertical: 4,
  },
  typingBubble: {
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    maxWidth: "90%",
  },
  composer: {
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  sendingHint: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  previewRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  previewImage: {
    width: 64,
    height: 64,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(127,127,127,0.25)",
  },
  previewRemove: {
    padding: 8,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(127,127,127,0.25)",
  },
  composerRow: {
    flexDirection: "row",
    gap: 10,
    alignItems: "flex-end",
  },
  attachButton: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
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
