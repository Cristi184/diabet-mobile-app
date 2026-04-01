/**
 * API layer for Supabase data. Do not log sensitive health payloads (e.g. request/response bodies).
 */
import { supabase, supabaseAnonKey, supabaseUrl } from "@/lib/supabase";
import * as FileSystem from "expo-file-system/legacy";

export interface GlucoseReadingRow {
  id: string;
  user_id: string;
  value: number;
  date: string;
  notes?: string | null;
  meal_tag?: string | null;
  created_at: string;
}

export interface MealRow {
  id: string;
  user_id: string;
  name: string;
  carbs: number;
  protein?: number | null;
  fat?: number | null;
  calories?: number | null;
  description?: string | null;
  date: string;
  photo_url?: string | null;
  created_at: string;
}

export interface LabResultRow {
  id: string;
  user_id: string;
  test_name: string;
  value: string;
  date: string;
  notes?: string | null;
  photo_url?: string | null;
  photo_urls?: string[] | null;
  created_at: string;
}

export interface AIDetectedLabResult {
  test_name: string;
  value: string;
  unit?: string;
  status?: "normal" | "high" | "low";
  notes?: string;
  date?: string;
}

export interface TreatmentLogRow {
  id: string;
  user_id: string;
  treatment_type: "insulin" | "pills";
  insulin_type?: "basal" | "rapid" | null;
  medication_name?: string | null;
  dose: number;
  dose_unit: string;
  timestamp: string;
  notes?: string | null;
  created_at: string;
}

export interface TreatmentPlanRow {
  id: string;
  patient_id: string;
  doctor_id: string;
  title: string;
  start_date: string;
  end_date: string | null;
  is_active: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface TreatmentItemRow {
  id: string;
  treatment_plan_id: string;
  type: "medication" | "lifestyle" | "other";
  name: string;
  dosage: string;
  frequency: string;
  time_of_day: string | null;
  instructions: string | null;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}

export interface InviteCodeRow {
  id: string;
  patient_id: string;
  code: string;
  expires_at: string;
  used: boolean;
  created_at: string;
}

export interface ChatMessageRow {
  id: string;
  user_id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
}

export type UserRole = "patient" | "doctor" | "nutritionist" | "family";

export interface UserProfile {
  id: string;
  email: string | null;
  full_name?: string | null;
  role?: UserRole | null;
  specialty?: string | null;
  clinic_name?: string | null;
  relation_to_patient?: string | null;
  diabetes_type?: string | null;
  age?: string | number | null;
  weight?: string | number | null;
  glucose_min?: number | null;
  glucose_max?: number | null;
}

export interface DirectMessageRow {
  id: string;
  sender_id: string;
  receiver_id: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

export interface Conversation {
  other_user: UserProfile;
  last_message?: DirectMessageRow;
  unread_count: number;
}

export interface CareRelationRow {
  id: string;
  caregiver_id: string;
  patient_id: string;
  relation_type: "doctor" | "nutritionist" | "family";
  created_at: string;
}

export interface UserConsentRow {
  id: string;
  user_id: string;
  consent_type: string;
  version: string;
  granted_at: string;
  withdrawn_at: string | null;
}

async function getAccessToken(): Promise<string> {
  // Prefer local session (works offline / avoids network flakiness of getUser()).
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (token) return token;

  // Fallback: try to fetch user (may require network).
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) throw new Error("Not authenticated");

  // If we have a user but no token, re-read session once more (in case it refreshed).
  const { data: sessionData2 } = await supabase.auth.getSession();
  const token2 = sessionData2.session?.access_token;
  if (!token2) throw new Error("Not authenticated");
  return token2;
}

function isMissingColumnError(err: unknown, column: string): boolean {
  const e = err as any;
  const msg = typeof e?.message === "string" ? e.message : "";
  return (
    e?.code === "PGRST204" && msg.toLowerCase().includes(column.toLowerCase())
  );
}

async function getAuthedUserId(): Promise<string> {
  // Prefer local session (works offline / avoids network flakiness of getUser()).
  const { data: sessionData } = await supabase.auth.getSession();
  const id = sessionData.session?.user?.id;
  if (id) return id;

  const { data: userData } = await supabase.auth.getUser();
  const id2 = userData.user?.id;
  if (!id2) throw new Error("Not authenticated");
  return id2;
}

function guessContentTypeFromUri(uri: string): string {
  const lower = uri.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".heic") || lower.endsWith(".heif")) return "image/heic";
  return "image/jpeg";
}

function base64ToUint8Array(base64: string): Uint8Array {
  // Minimal base64 decoder (no Buffer dependency).
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
  let str = base64.replace(/[\r\n]+/g, "");
  let output: number[] = [];
  for (let i = 0; i < str.length; i += 4) {
    const enc1 = chars.indexOf(str.charAt(i));
    const enc2 = chars.indexOf(str.charAt(i + 1));
    const enc3 = chars.indexOf(str.charAt(i + 2));
    const enc4 = chars.indexOf(str.charAt(i + 3));
    const chr1 = (enc1 << 2) | (enc2 >> 4);
    const chr2 = ((enc2 & 15) << 4) | (enc3 >> 2);
    const chr3 = ((enc3 & 3) << 6) | enc4;
    output.push(chr1);
    if (enc3 !== 64) output.push(chr2);
    if (enc4 !== 64) output.push(chr3);
  }
  return new Uint8Array(output);
}

export const storageAPI = {
  async uploadHealthPhoto(params: {
    uri: string;
    type: "meals" | "labs";
  }): Promise<string> {
    const userId = await getAuthedUserId();
    const fileName = `${userId}/${params.type}/${Date.now()}-${Math.random().toString(16).slice(2)}.jpg`;
    const contentType = guessContentTypeFromUri(params.uri);

    // Read file as base64 and upload bytes
    const base64 = await FileSystem.readAsStringAsync(params.uri, {
      encoding: "base64",
    });
    const bytes = base64ToUint8Array(base64);

    const { error } = await supabase.storage
      .from("health-photos")
      .upload(fileName, bytes, {
        contentType,
        upsert: false,
      });
    if (error) throw error;

    const { data } = supabase.storage
      .from("health-photos")
      .getPublicUrl(fileName);
    if (!data?.publicUrl) throw new Error("Upload failed: missing public URL");
    return data.publicUrl;
  },
};

export const inviteCodeAPI = {
  async generate(): Promise<InviteCodeRow> {
    const token = await getAccessToken();
    const response = await fetch(
      `${supabaseUrl}/functions/v1/app_adf262f319_generate_invite_code`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: supabaseAnonKey,
          "Content-Type": "application/json",
        },
      },
    );

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const details = payload?.details ? ` · ${String(payload.details)}` : "";
      throw new Error(
        `${payload?.error || "Failed to generate invite code"} (HTTP ${response.status})${details}`,
      );
    }

    return payload as InviteCodeRow;
  },

  async getAllForPatient(patientId: string): Promise<InviteCodeRow[]> {
    const { data, error } = await supabase
      .from("app_adf262f319_invite_codes")
      .select("*")
      .eq("patient_id", patientId)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as InviteCodeRow[];
  },
};

export const labAIAPI = {
  async analyze(params: {
    imageBase64: string;
    userId?: string;
  }): Promise<AIDetectedLabResult[]> {
    const userId = params.userId ?? (await getAuthedUserId());
    const { data, error } = await supabase.functions.invoke(
      "app_adf262f319_analyze_lab",
      {
        body: { image: params.imageBase64, userId },
      },
    );
    if (error) throw error;
    const results = (data as any)?.results;
    if (!Array.isArray(results)) return [];
    return results as AIDetectedLabResult[];
  },
};

export interface AIMealAnalysis {
  name?: string;
  carbs?: number;
  protein?: number;
  fat?: number;
  calories?: number;
  description?: string;
}

export const mealAIAPI = {
  async analyze(params: {
    imageBase64?: string;
    description?: string;
    userId?: string;
  }): Promise<AIMealAnalysis> {
    const userId = params.userId ?? (await getAuthedUserId());
    const image = params.imageBase64;
    const description = params.description?.trim()
      ? params.description.trim()
      : undefined;
    if (!image && !description)
      throw new Error("AI: imaginea sau descrierea este necesară.");

    const { data, error } = await supabase.functions.invoke(
      "app_adf262f319_analyze_meal",
      {
        body: { image, description, userId },
      },
    );
    if (error) throw error;
    return (data ?? {}) as AIMealAnalysis;
  },
};

export async function getUserProfile(
  userId: string,
): Promise<UserProfile | null> {
  try {
    const token = await getAccessToken();
    const response = await fetch(
      `${supabaseUrl}/functions/v1/app_adf262f319_get_user_profile`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ user_id: userId }),
      },
    );
    if (!response.ok) return null;
    const data = await response.json();
    return data.profile ?? null;
  } catch {
    return null;
  }
}

export const glucoseAPI = {
  async getAll(userId: string): Promise<GlucoseReadingRow[]> {
    // Mirror the web client: select all columns.
    // This avoids schema-cache errors when optional columns are missing (e.g. `meal_tag`).
    const { data, error } = await supabase
      .from("app_adf262f319_glucose_readings")
      .select("*")
      .eq("user_id", userId)
      .order("date", { ascending: false });
    if (error) throw error;
    return (data ?? []) as GlucoseReadingRow[];
  },

  async create(
    input: Omit<GlucoseReadingRow, "id" | "created_at">,
  ): Promise<GlucoseReadingRow> {
    const { data, error } = await supabase
      .from("app_adf262f319_glucose_readings")
      .insert(input as any)
      .select("*")
      .single();
    if (!error) return data as GlucoseReadingRow;

    // Backward-compatible retry if column isn't deployed yet
    if (isMissingColumnError(error, "meal_tag")) {
      const { meal_tag: _mt, ...rest } = input as any;
      const { data: data2, error: error2 } = await supabase
        .from("app_adf262f319_glucose_readings")
        .insert(rest)
        .select("*")
        .single();
      if (error2) throw error2;
      return data2 as GlucoseReadingRow;
    }

    throw error;
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from("app_adf262f319_glucose_readings")
      .delete()
      .eq("id", id);
    if (error) throw error;
  },
};

export const mealsAPI = {
  async getAll(userId: string): Promise<MealRow[]> {
    const { data, error } = await supabase
      .from("app_adf262f319_meals")
      .select("*")
      .eq("user_id", userId)
      .order("date", { ascending: false });
    if (error) throw error;
    return (data ?? []) as MealRow[];
  },

  async create(input: Omit<MealRow, "id" | "created_at">): Promise<MealRow> {
    const { data, error } = await supabase
      .from("app_adf262f319_meals")
      .insert(input)
      .select("*")
      .single();
    if (error) throw error;
    return data as MealRow;
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from("app_adf262f319_meals")
      .delete()
      .eq("id", id);
    if (error) throw error;
  },
};

export const labsAPI = {
  async getAll(userId: string): Promise<LabResultRow[]> {
    const { data, error } = await supabase
      .from("app_adf262f319_lab_results")
      .select("*")
      .eq("user_id", userId)
      .order("date", { ascending: false });
    if (error) throw error;
    return (data ?? []) as LabResultRow[];
  },

  async create(
    input: Omit<LabResultRow, "id" | "created_at">,
  ): Promise<LabResultRow> {
    const { data, error } = await supabase
      .from("app_adf262f319_lab_results")
      .insert(input)
      .select("*")
      .single();
    if (error) throw error;
    return data as LabResultRow;
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from("app_adf262f319_lab_results")
      .delete()
      .eq("id", id);
    if (error) throw error;
  },
};

export const treatmentAPI = {
  async getAll(userId: string): Promise<TreatmentLogRow[]> {
    const { data, error } = await supabase
      .from("app_adf262f319_insulin_logs")
      .select("*")
      .eq("user_id", userId)
      .order("timestamp", { ascending: false });
    if (error) throw error;
    return (data ?? []) as TreatmentLogRow[];
  },

  async create(
    input: Omit<TreatmentLogRow, "id" | "created_at">,
  ): Promise<TreatmentLogRow> {
    const { data, error } = await supabase
      .from("app_adf262f319_insulin_logs")
      .insert(input)
      .select("*")
      .single();
    if (error) throw error;
    return data as TreatmentLogRow;
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from("app_adf262f319_insulin_logs")
      .delete()
      .eq("id", id);
    if (error) throw error;
  },
};

export const treatmentPlanAPI = {
  async getActiveByPatient(
    patientId: string,
  ): Promise<TreatmentPlanRow | null> {
    const { data, error } = await supabase
      .from("app_adf262f319_treatment_plans")
      .select("*")
      .eq("patient_id", patientId)
      .eq("is_active", true)
      .order("start_date", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return (data ?? null) as TreatmentPlanRow | null;
  },
};

export type TreatmentItemUpdatePayload = Partial<
  Pick<
    TreatmentItemRow,
    "type" | "name" | "dosage" | "frequency" | "time_of_day" | "instructions"
  >
>;

export type TreatmentItemCreatePayload = Pick<
  TreatmentItemRow,
  "treatment_plan_id" | "type" | "name" | "dosage" | "frequency"
> & {
  time_of_day?: string | null;
  instructions?: string | null;
};

export const treatmentItemAPI = {
  async getByPlan(planId: string): Promise<TreatmentItemRow[]> {
    const { data, error } = await supabase
      .from("app_adf262f319_treatment_items")
      .select("*")
      .eq("treatment_plan_id", planId)
      .is("deleted_at", null)
      .order("created_at", { ascending: true });
    if (error) throw error;
    return (data ?? []) as TreatmentItemRow[];
  },

  /** Elemente șterse (soft delete) pentru istoric. */
  async getHistoryByPlan(planId: string): Promise<TreatmentItemRow[]> {
    const { data, error } = await supabase
      .from("app_adf262f319_treatment_items")
      .select("*")
      .eq("treatment_plan_id", planId)
      .not("deleted_at", "is", null)
      .order("deleted_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as TreatmentItemRow[];
  },

  /** Soft delete: setează deleted_at. */
  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from("app_adf262f319_treatment_items")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id);
    if (error) throw error;
  },

  async update(
    id: string,
    payload: TreatmentItemUpdatePayload,
  ): Promise<TreatmentItemRow> {
    const { data, error } = await supabase
      .from("app_adf262f319_treatment_items")
      .update(payload)
      .eq("id", id)
      .select("*")
      .single();
    if (error) throw error;
    return data as TreatmentItemRow;
  },

  async create(
    planId: string,
    payload: Omit<TreatmentItemCreatePayload, "treatment_plan_id">,
  ): Promise<TreatmentItemRow> {
    const { data, error } = await supabase
      .from("app_adf262f319_treatment_items")
      .insert({
        treatment_plan_id: planId,
        type: payload.type,
        name: payload.name,
        dosage: payload.dosage,
        frequency: payload.frequency,
        time_of_day: payload.time_of_day ?? null,
        instructions: payload.instructions ?? null,
      })
      .select("*")
      .single();
    if (error) throw error;
    return data as TreatmentItemRow;
  },
};

export const chatAPI = {
  async getPage(params: {
    userId: string;
    limit: number;
    beforeCreatedAt?: string;
  }): Promise<ChatMessageRow[]> {
    let q = supabase
      .from("app_adf262f319_chat_messages")
      .select("*")
      .eq("user_id", params.userId)
      .order("created_at", { ascending: false })
      .limit(params.limit);

    if (params.beforeCreatedAt) {
      q = q.lt("created_at", params.beforeCreatedAt);
    }

    const { data, error } = await q;
    if (error) throw error;
    return (data ?? []) as ChatMessageRow[];
  },

  async getAll(userId: string): Promise<ChatMessageRow[]> {
    const { data, error } = await supabase
      .from("app_adf262f319_chat_messages")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: true });
    if (error) throw error;
    return (data ?? []) as ChatMessageRow[];
  },

  async create(
    input: Omit<ChatMessageRow, "id" | "created_at">,
  ): Promise<ChatMessageRow> {
    const { data, error } = await supabase
      .from("app_adf262f319_chat_messages")
      .insert(input)
      .select("*")
      .single();
    if (error) throw error;
    return data as ChatMessageRow;
  },

  async deleteAll(userId: string): Promise<void> {
    const { error } = await supabase
      .from("app_adf262f319_chat_messages")
      .delete()
      .eq("user_id", userId);
    if (error) throw error;
  },
};

/** Context from last 24h sent to AI so it can give contextual advice. */
export type AiChatContext24h = {
  summary?: {
    latestGlucoseMgDl?: number;
    latestGlucoseAt?: number;
    previousGlucoseMgDl?: number;
    deltaMgDl?: number;
    inRangePct?: number;
    lowsCount?: number;
    highsCount?: number;
    glucoseReadingsCount?: number;
    sensorReadingsCount?: number;
    lastSensorReadingMgDl?: number;
    lastSensorReadingAt?: number;
    mealsCount?: number;
    treatmentsCount?: number;
    totalCarbsG?: number;
    totalInsulinUnits?: number;
    glucoseMinTargetMgDl?: number;
    glucoseMaxTargetMgDl?: number;
  };
  glucose?: Array<{
    valueMgDl: number;
    timestamp: number;
    meal?: string;
    note?: string;
  }>;
  meals?: Array<{
    name: string;
    carbsG: number;
    proteinG?: number;
    fatG?: number;
    calories?: number;
    timestamp: number;
    note?: string;
  }>;
  treatments?: Array<{
    treatmentType: string;
    insulinType?: string;
    medicationName?: string;
    dose: number;
    doseUnit: string;
    timestamp: number;
    notes?: string;
  }>;
};

export const aiChatAPI = {
  async ask(
    message: string,
    imageBase64?: string | null,
    context24h?: AiChatContext24h | null,
  ): Promise<string> {
    const token = await getAccessToken();
    const body: {
      message: string;
      image_base64?: string;
      context_24h?: AiChatContext24h;
    } = { message };
    if (imageBase64) body.image_base64 = imageBase64;
    if (context24h) body.context_24h = context24h;

    const response = await fetch(
      `${supabaseUrl}/functions/v1/app_adf262f319_ai_chat`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(payload?.error || "AI chat failed");
    }

    return payload?.response || "Îmi pare rău, nu am putut genera un răspuns.";
  },
};

export const directMessageAPI = {
  async send(receiverId: string, message: string): Promise<DirectMessageRow> {
    const token = await getAccessToken();
    const response = await fetch(
      `${supabaseUrl}/functions/v1/app_adf262f319_send_message`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: supabaseAnonKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ receiver_id: receiverId, message }),
      },
    );
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      // Fallback if edge function isn't deployed yet
      if (response.status === 404 || response.status === 401) {
        const senderId = await getAuthedUserId();
        const { data, error } = await supabase
          .from("app_adf262f319_messages")
          .insert({
            sender_id: senderId,
            receiver_id: receiverId,
            message,
            is_read: false,
          })
          .select("*")
          .single();
        if (error) throw error;
        return data as DirectMessageRow;
      }
      const details = payload?.details ? ` · ${String(payload.details)}` : "";
      throw new Error(
        `${payload?.error || "Failed to send message"} (HTTP ${response.status})${details}`,
      );
    }
    return payload.message as DirectMessageRow;
  },

  async getMessages(otherUserId: string): Promise<DirectMessageRow[]> {
    const token = await getAccessToken();
    const response = await fetch(
      `${supabaseUrl}/functions/v1/app_adf262f319_get_messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: supabaseAnonKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ other_user_id: otherUserId }),
      },
    );
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      // Fallback if edge function isn't deployed yet
      if (response.status === 404 || response.status === 401) {
        const me = await getAuthedUserId();
        const { data, error } = await supabase
          .from("app_adf262f319_messages")
          .select("*")
          .or(
            `and(sender_id.eq.${me},receiver_id.eq.${otherUserId}),and(sender_id.eq.${otherUserId},receiver_id.eq.${me})`,
          )
          .order("created_at", { ascending: true });
        if (error) throw error;
        return (data ?? []) as DirectMessageRow[];
      }
      const details = payload?.details ? ` · ${String(payload.details)}` : "";
      throw new Error(
        `${payload?.error || "Failed to fetch messages"} (HTTP ${response.status})${details}`,
      );
    }
    return (payload.messages ?? []) as DirectMessageRow[];
  },

  async markAsRead(senderId: string): Promise<void> {
    const token = await getAccessToken();
    const response = await fetch(
      `${supabaseUrl}/functions/v1/app_adf262f319_mark_messages_read`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: supabaseAnonKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ sender_id: senderId }),
      },
    );
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      // Fallback if edge function isn't deployed yet
      if (response.status === 404 || response.status === 401) {
        const me = await getAuthedUserId();
        const { error } = await supabase
          .from("app_adf262f319_messages")
          .update({ is_read: true })
          .eq("sender_id", senderId)
          .eq("receiver_id", me)
          .eq("is_read", false);
        if (error) throw error;
        return;
      }
      const details = payload?.details ? ` · ${String(payload.details)}` : "";
      throw new Error(
        `${payload?.error || "Failed to mark messages as read"} (HTTP ${response.status})${details}`,
      );
    }
  },

  async getConversations(): Promise<Conversation[]> {
    const { data: auth } = await supabase.auth.getUser();
    const user = auth.user;
    if (!user) return [];

    const { data: messages, error } = await supabase
      .from("app_adf262f319_messages")
      .select("*")
      .or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`)
      .order("created_at", { ascending: false });
    if (error) return [];

    const conversationMap = new Map<string, DirectMessageRow[]>();
    (messages ?? []).forEach((msg: any) => {
      const otherUserId =
        msg.sender_id === user.id ? msg.receiver_id : msg.sender_id;
      if (!conversationMap.has(otherUserId))
        conversationMap.set(otherUserId, []);
      conversationMap.get(otherUserId)!.push(msg as DirectMessageRow);
    });

    const conversations: Conversation[] = [];
    for (const [otherUserId, msgs] of conversationMap.entries()) {
      const otherUser = await getUserProfile(otherUserId);
      if (!otherUser) continue;
      const unreadCount = msgs.filter(
        (m) => m.receiver_id === user.id && !m.is_read,
      ).length;
      conversations.push({
        other_user: otherUser,
        last_message: msgs[0],
        unread_count: unreadCount,
      });
    }
    return conversations;
  },

  async getUnreadCountsForReceiver(
    receiverId: string,
  ): Promise<Record<string, number>> {
    const { data, error } = await supabase
      .from("app_adf262f319_messages")
      .select("sender_id")
      .eq("receiver_id", receiverId)
      .eq("is_read", false);

    if (error) return {};

    const counts: Record<string, number> = {};
    (data ?? []).forEach((row: any) => {
      const senderId = String(row.sender_id);
      counts[senderId] = (counts[senderId] ?? 0) + 1;
    });
    return counts;
  },

  async subscribeToMessages(callback: (message: DirectMessageRow) => void) {
    const { data: auth } = await supabase.auth.getUser();
    const user = auth.user;
    if (!user) return supabase.channel("messages-empty").subscribe();

    return supabase
      .channel("messages")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "app_adf262f319_messages",
          filter: `receiver_id=eq.${user.id}`,
        },
        (payload) => callback(payload.new as DirectMessageRow),
      )
      .subscribe();
  },
};

export const careRelationAPI = {
  async getAllForPatient(patientId: string): Promise<CareRelationRow[]> {
    const { data, error } = await supabase
      .from("app_adf262f319_care_relations")
      .select("*")
      .eq("patient_id", patientId)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as CareRelationRow[];
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from("app_adf262f319_care_relations")
      .delete()
      .eq("id", id);
    if (error) throw error;
  },
};

const CONSENT_VERSION_HEALTH = "v1.0";
const CONSENT_VERSION_TERMS = "v1.0";

export const consentAPI = {
  async getConsents(userId: string): Promise<UserConsentRow[]> {
    const { data, error } = await supabase
      .from("app_adf262f319_user_consents")
      .select("*")
      .eq("user_id", userId)
      .order("granted_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as UserConsentRow[];
  },

  /** Returns true if user has active (non-withdrawn) health_data consent. */
  async hasHealthDataConsent(userId: string): Promise<boolean> {
    const { data, error } = await supabase
      .from("app_adf262f319_user_consents")
      .select("id")
      .eq("user_id", userId)
      .eq("consent_type", "health_data")
      .is("withdrawn_at", null)
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return !!data;
  },

  async grantHealthDataConsent(userId: string): Promise<UserConsentRow> {
    const { data, error } = await supabase
      .from("app_adf262f319_user_consents")
      .upsert(
        {
          user_id: userId,
          consent_type: "health_data",
          version: CONSENT_VERSION_HEALTH,
          granted_at: new Date().toISOString(),
          withdrawn_at: null,
        },
        { onConflict: "user_id,consent_type" },
      )
      .select("*")
      .single();
    if (error) throw error;
    return data as UserConsentRow;
  },

  async grantTermsConsent(userId: string): Promise<UserConsentRow> {
    const { data, error } = await supabase
      .from("app_adf262f319_user_consents")
      .upsert(
        {
          user_id: userId,
          consent_type: "terms",
          version: CONSENT_VERSION_TERMS,
          granted_at: new Date().toISOString(),
          withdrawn_at: null,
        },
        { onConflict: "user_id,consent_type" },
      )
      .select("*")
      .single();
    if (error) throw error;
    return data as UserConsentRow;
  },

  async withdrawConsent(
    userId: string,
    consentType: "health_data" | "terms",
  ): Promise<void> {
    const { error } = await supabase
      .from("app_adf262f319_user_consents")
      .update({ withdrawn_at: new Date().toISOString() })
      .eq("user_id", userId)
      .eq("consent_type", consentType);
    if (error) throw error;
  },
};

/** Export all data for the current user (profile + health entries + consents). For GDPR data portability. */
export type ExportedUserData = {
  exported_at: string;
  user_id: string;
  profile: Record<string, unknown>;
  glucose_readings: GlucoseReadingRow[];
  meals: MealRow[];
  lab_results: LabResultRow[];
  treatment_logs: TreatmentLogRow[];
  treatment_plans: TreatmentPlanRow[];
  treatment_items: TreatmentItemRow[];
  consents: UserConsentRow[];
  invite_codes: InviteCodeRow[];
};

export const exportAPI = {
  async exportUserData(userId: string): Promise<ExportedUserData> {
    const [
      { data: session },
      glucose,
      meals,
      labs,
      treatmentLogs,
      consents,
      inviteCodes,
    ] = await Promise.all([
      supabase.auth.getSession(),
      glucoseAPI.getAll(userId),
      mealsAPI.getAll(userId),
      labsAPI.getAll(userId),
      treatmentAPI.getAll(userId),
      consentAPI.getConsents(userId),
      inviteCodeAPI.getAllForPatient(userId).catch(() => []),
    ]);

    const activePlan = await treatmentPlanAPI.getActiveByPatient(userId);
    const planItems = activePlan
      ? await treatmentItemAPI.getByPlan(activePlan.id)
      : [];
    const allPlans =
      (await supabase
        .from("app_adf262f319_treatment_plans")
        .select("*")
        .eq("patient_id", userId)
        .then((r) => (r.data ?? []) as TreatmentPlanRow[])) ?? [];
    const allPlanIds = allPlans.map((p) => p.id);
    const allItems: TreatmentItemRow[] = [];
    for (const planId of allPlanIds) {
      const items = await treatmentItemAPI.getByPlan(planId);
      allItems.push(...items);
    }

    const user = session?.session?.user;
    const profile: Record<string, unknown> = {
      email: user?.email ?? null,
      created_at: user?.created_at ?? null,
      ...(user?.user_metadata ?? {}),
    };

    return {
      exported_at: new Date().toISOString(),
      user_id: userId,
      profile,
      glucose_readings: glucose,
      meals,
      lab_results: labs,
      treatment_logs: treatmentLogs,
      treatment_plans: allPlans,
      treatment_items: allItems,
      consents,
      invite_codes: inviteCodes,
    };
  },
};
