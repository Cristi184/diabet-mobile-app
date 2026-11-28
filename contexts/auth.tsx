import React, {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
} from "react";

import * as Linking from "expo-linking";

import { passwordRecovery, getRecoveryRedirect, scrubRecoveryUrl, restoreInterruptedRecovery } from "@/lib/recovery-client";
import type { RecoveryState } from "@/lib/password-recovery";
import type { Session, User } from "@supabase/supabase-js";

import { consentAPI } from "@/lib/api";
import { supabase, type UserRole } from "@/lib/supabase";

type AuthContextValue = {
  initializing: boolean;
  recovery: RecoveryState;
  session: Session | null;
  user: User | null;
  role: UserRole | null;
  isPatientOnboarded: boolean;
  isPatientPoliciesAccepted: boolean;
  /** From DB: explicit health-data consent (non-withdrawn). null = not loaded yet. */
  hasHealthDataConsent: boolean | null;
  refreshHealthConsent: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signUpPatient: (params: {
    email: string;
    password: string;
    fullName: string;
  }) => Promise<void>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  updateProfile: (updates: {
    email?: string;
    full_name?: string;
    diabetes_type?: string;
    age?: string;
    date_of_birth?: string;
    weight?: string;
    glucose_min?: string;
    glucose_max?: string;
    onboarding_completed?: boolean;
    policies_accepted?: boolean;
    policies_accepted_at?: string;
  }) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  deleteAccount: (confirm: "DELETE") => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function roleFromUser(user: User | null): UserRole | null {
  const raw = (user?.user_metadata as any)?.role;
  if (typeof raw !== "string") return null;
  const r = raw.trim().toLowerCase();
  // Support legacy/RO values and fuzzy variants
  if (
    r === "pacient" ||
    r.startsWith("pacient") ||
    r.includes("patient") ||
    r.includes("pacient")
  )
    return "patient";
  if (r === "medic" || r.includes("doctor") || r.includes("medic"))
    return "doctor";
  if (r.includes("nutri")) return "nutritionist";
  if (r.includes("family") || r.includes("famil")) return "family";
  return r === "patient" ||
    r === "doctor" ||
    r === "nutritionist" ||
    r === "family"
    ? (r as UserRole)
    : null;
}

function isOnboardedPatient(user: User | null) {
  const meta = (user?.user_metadata as any) ?? {};
  if (meta.onboarding_completed === true) return true;
  // fallback heuristic
  return !!(meta.diabetes_type && meta.glucose_min && meta.glucose_max);
}

function isPoliciesAccepted(user: User | null) {
  const meta = (user?.user_metadata as any) ?? {};
  if (meta.policies_accepted === true) return true;
  // Allow legacy keys if you decide to use them later
  if (meta.terms_accepted === true) return true;
  if (
    typeof meta.policies_accepted_at === "string" &&
    meta.policies_accepted_at.trim()
  )
    return true;
  if (
    typeof meta.terms_accepted_at === "string" &&
    meta.terms_accepted_at.trim()
  )
    return true;
  return false;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [recovery, setRecovery] = useState(passwordRecovery.state);
  const [initializing, setInitializing] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [hasHealthDataConsent, setHasHealthDataConsent] = useState<
    boolean | null
  >(null);

  const refreshHealthConsent = useCallback(async () => {
    const { data } = await supabase.auth.getUser();
    const uid = data.user?.id;
    if (!uid) {
      setHasHealthDataConsent(null);
      return;
    }
    try {
      const has = await consentAPI.hasHealthDataConsent(uid);
      setHasHealthDataConsent(has);
    } catch {
      setHasHealthDataConsent(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    const stopRecovery = passwordRecovery.subscribe(state => { if (mounted) setRecovery(state); });
    const handleUrl = async (url: string) => {
      await passwordRecovery.open(url, getRecoveryRedirect(), scrubRecoveryUrl);
    };
    const linking = Linking.addEventListener('url', ({ url }) => {
      void handleUrl(url).catch(() => passwordRecovery.restoreInterruptedRecovery());
    });
    let authRevision = 0;
    const { data: sub } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      authRevision++;
      // Callback stays synchronous: awaiting Auth methods here can deadlock the SDK.
      passwordRecovery.onAuthEvent(event, nextSession?.user.id);
      setSession(nextSession ?? null);
    });
    void (async () => {
      try {
        await restoreInterruptedRecovery();
        const initialUrl = await Linking.getInitialURL();
        if (initialUrl) await handleUrl(initialUrl);
        const revision = authRevision;
        const { data } = await supabase.auth.getSession();
        if (mounted && revision === authRevision) setSession(data.session ?? null);
      } finally {
        if (mounted) setInitializing(false);
      }
    })().catch(() => {
      // Fail closed if initialization or recovery-marker storage cannot be read.
      passwordRecovery.restoreInterruptedRecovery();
      if (mounted) setInitializing(false);
    });

    return () => {
      mounted = false;
      stopRecovery();
      linking.remove();
      sub.subscription.unsubscribe();
    };
  }, []);

  const visibleSession = !initializing && recovery.phase === "idle" ? session : null;
  const user = visibleSession?.user ?? null;
  const role = useMemo(() => roleFromUser(user), [user]);

  useEffect(() => {
    if (!user?.id || role !== "patient") {
      setHasHealthDataConsent(null);
      return;
    }
    let mounted = true;
    consentAPI
      .hasHealthDataConsent(user.id)
      .then((has) => {
        if (mounted) setHasHealthDataConsent(has);
      })
      .catch(() => {
        if (mounted) setHasHealthDataConsent(false);
      });
    return () => {
      mounted = false;
    };
  }, [user?.id, role]);

  const isPatientOnboarded = useMemo(
    () => (role === "patient" ? isOnboardedPatient(user) : false),
    [role, user],
  );
  const isPatientPoliciesAccepted = useMemo(
    () => (role === "patient" ? isPoliciesAccepted(user) : false),
    [role, user],
  );

  const signIn: AuthContextValue["signIn"] = async (email, password) => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) throw error;

    // Always re-fetch user to avoid stale metadata on some clients
    const { data: freshUserData } = await supabase.auth.getUser();
    const signedInUser = freshUserData.user ?? data.user ?? null;
    const r = roleFromUser(signedInUser);

    // If role is missing (legacy accounts), auto-migrate to patient for the mobile patient app.
    if (r == null) {
      const { error: updateErr } = await supabase.auth.updateUser({
        data: { role: "patient" },
      });
      if (updateErr) {
        await supabase.auth.signOut();
        throw new Error(
          "Cont fără rol. Nu am putut seta rolul de pacient. Încearcă din nou.",
        );
      }
      // Ensure metadata is updated before continuing
      const { data: after } = await supabase.auth.getUser();
      const rr = roleFromUser(after.user ?? null);
      if (rr !== "patient") {
        await supabase.auth.signOut();
        throw new Error(
          "Nu am putut confirma rolul de pacient. Încearcă din nou.",
        );
      }
      return;
    }

    if (r !== "patient") {
      await supabase.auth.signOut();
      throw new Error(`Acest cont nu este de pacient (rol: ${r}).`);
    }
  };

  const signUpPatient: AuthContextValue["signUpPatient"] = async ({
    email,
    password,
    fullName,
  }) => {
    const { error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: {
          full_name: fullName.trim(),
          role: "patient",
        },
      },
    });
    if (error) throw error;
  };

  const signOut: AuthContextValue["signOut"] = async () => {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  };

  const resetPassword: AuthContextValue["resetPassword"] = async (email) => {
    await passwordRecovery.request(email, getRecoveryRedirect());
  };

  const updateProfile: AuthContextValue["updateProfile"] = async (updates) => {
    // Patient-only guard
    const r = roleFromUser(user);
    if (r != null && r !== "patient")
      throw new Error("Acest cont nu este de pacient.");
    // If role is missing, allow updates (legacy accounts) and set role to patient.
    if (r == null) {
      await supabase.auth.updateUser({ data: { role: "patient" } });
    }

    const payload: { email?: string; data?: Record<string, unknown> } = {};

    if (updates.email) payload.email = updates.email.trim();

    const data: Record<string, unknown> = {};
    if (updates.full_name !== undefined) data.full_name = updates.full_name;
    if (updates.diabetes_type !== undefined)
      data.diabetes_type = updates.diabetes_type;
    if (updates.age !== undefined) data.age = updates.age;
    if (updates.date_of_birth !== undefined)
      data.date_of_birth = updates.date_of_birth;
    if (updates.weight !== undefined) data.weight = updates.weight;
    if (updates.glucose_min !== undefined)
      data.glucose_min = updates.glucose_min;
    if (updates.glucose_max !== undefined)
      data.glucose_max = updates.glucose_max;
    if (updates.onboarding_completed !== undefined)
      data.onboarding_completed = updates.onboarding_completed;
    if (updates.policies_accepted !== undefined)
      data.policies_accepted = updates.policies_accepted;
    if (updates.policies_accepted_at !== undefined)
      data.policies_accepted_at = updates.policies_accepted_at;

    if (Object.keys(data).length > 0) payload.data = data;

    const { error } = await supabase.auth.updateUser(payload);
    if (error) throw error;

    // Ensure session/user metadata refreshes so route guards (onboarding/policies) update immediately.
    try {
      await supabase.auth.refreshSession();
    } catch {
      // ignore
    }

    // Also refresh local session state in this provider (refreshSession might not emit events everywhere).
    try {
      const { data: next } = await supabase.auth.getSession();
      setSession(next.session ?? null);
    } catch {
      // ignore
    }
  };

  const updatePassword: AuthContextValue["updatePassword"] = async (
    newPassword,
  ) => {
    const r = roleFromUser(user);
    if (r != null && r !== "patient")
      throw new Error("Acest cont nu este de pacient.");

    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw error;
  };

  const deleteAccount: AuthContextValue["deleteAccount"] = async (confirm) => {
    const r = roleFromUser(user);
    if (r != null && r !== "patient")
      throw new Error("Acest cont nu este de pacient.");
    if (confirm !== "DELETE")
      throw new Error('Tastează "DELETE" pentru a confirma ștergerea contului');
    if (!user?.id) throw new Error("Utilizatorul nu a fost găsit");

    const { data } = await supabase.auth.getSession();
    const session = data.session;
    if (!session) throw new Error("Nu există o sesiune activă");

    const { error } = await supabase.functions.invoke(
      "app_adf262f319_delete_user_account",
      {
        body: { user_id: user.id },
        headers: { Authorization: `Bearer ${session.access_token}` },
      },
    );
    if (error) throw error;

    // Ensure local sign-out too.
    await supabase.auth.signOut();
  };

  const value: AuthContextValue = {
      initializing,
      recovery,
      session: visibleSession,
      user,
      role,
      isPatientOnboarded,
      isPatientPoliciesAccepted,
      hasHealthDataConsent,
      refreshHealthConsent,
      signIn,
      signUpPatient,
      signOut,
      resetPassword,
      updateProfile,
      updatePassword,
      deleteAccount,
    };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>.");
  return ctx;
}
