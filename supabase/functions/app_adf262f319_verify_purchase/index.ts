/**
 * Verifies a Google Play subscription purchase and updates the user's
 * subscription status in user_subscriptions.
 *
 * Body: { purchase_token: string; product_id: string }
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const GOOGLE_PLAY_PACKAGE_NAME =
  Deno.env.get("GOOGLE_PLAY_PACKAGE_NAME") ?? "com.crosty342.glucontrol";
const GOOGLE_PLAY_SCOPE = "https://www.googleapis.com/auth/androidpublisher";
const GOOGLE_PLAY_TOKEN_URL = "https://oauth2.googleapis.com/token";

const VALID_PRODUCT_IDS = new Set([
  "com.crosty342.glucontrol.ai_monthly",
  "com.crosty342.glucontrol.ai_yearly",
]);

const ACTIVE_SUBSCRIPTION_STATES = new Set([
  "SUBSCRIPTION_STATE_ACTIVE",
  "SUBSCRIPTION_STATE_IN_GRACE_PERIOD",
  "SUBSCRIPTION_STATE_CANCELED",
]);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

type GoogleServiceAccountKey = {
  client_email: string;
  private_key: string;
  token_uri?: string;
};

type GooglePlaySubscriptionPurchase = {
  subscriptionState?: string;
  acknowledgementState?: string;
  lineItems?: Array<{
    productId?: string;
    expiryTime?: string;
    latestSuccessfulOrderId?: string;
  }>;
};

type VerifiedPurchase = {
  isSubscribed: boolean;
  expiresAt: string;
  productId: string;
  acknowledgementState: string | null;
  subscriptionState: string | null;
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function base64UrlEncode(input: string | Uint8Array): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const base64 = pem
    .replace("-----BEGIN PRIVATE KEY-----", "")
    .replace("-----END PRIVATE KEY-----", "")
    .replace(/\s+/g, "");
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function getGoogleServiceAccountKey(): GoogleServiceAccountKey {
  const rawKey = Deno.env.get("GOOGLE_PLAY_SERVICE_ACCOUNT_KEY");
  if (!rawKey) {
    throw new Error(
      "Missing GOOGLE_PLAY_SERVICE_ACCOUNT_KEY secret. Add the Google Play service account JSON in Supabase Edge Function secrets.",
    );
  }

  try {
    const parsed = JSON.parse(rawKey) as GoogleServiceAccountKey;
    if (!parsed.client_email || !parsed.private_key) {
      throw new Error("Service account JSON is missing client_email or private_key.");
    }
    return parsed;
  } catch (error) {
    throw new Error(
      `Invalid GOOGLE_PLAY_SERVICE_ACCOUNT_KEY JSON: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

async function getGooglePlayAccessToken(): Promise<string> {
  const serviceAccount = getGoogleServiceAccountKey();
  const issuedAt = Math.floor(Date.now() / 1000);
  const expiresAt = issuedAt + 60 * 60;
  const tokenUrl = serviceAccount.token_uri ?? GOOGLE_PLAY_TOKEN_URL;

  const jwtHeader = { alg: "RS256", typ: "JWT" };
  const jwtPayload = {
    iss: serviceAccount.client_email,
    sub: serviceAccount.client_email,
    scope: GOOGLE_PLAY_SCOPE,
    aud: tokenUrl,
    iat: issuedAt,
    exp: expiresAt,
  };

  const signingInput = `${base64UrlEncode(JSON.stringify(jwtHeader))}.${base64UrlEncode(JSON.stringify(jwtPayload))}`;
  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(serviceAccount.private_key),
    {
      name: "RSASSA-PKCS1-v1_5",
      hash: "SHA-256",
    },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    privateKey,
    new TextEncoder().encode(signingInput),
  );
  const assertion = `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;

  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Failed to get Google access token: ${response.status} ${errorText}`);
  }

  const data = await response.json() as { access_token?: string };
  if (!data.access_token) {
    throw new Error("Google OAuth response did not contain access_token.");
  }

  return data.access_token;
}

async function verifyWithGooglePlay(
  purchaseToken: string,
  expectedProductId: string,
): Promise<VerifiedPurchase> {
  const accessToken = await getGooglePlayAccessToken();
  const url =
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(GOOGLE_PLAY_PACKAGE_NAME)}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`;

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Google Play verification failed: ${response.status} ${errorText}`,
    );
  }

  const purchase = await response.json() as GooglePlaySubscriptionPurchase;
  const matchingLineItems = (purchase.lineItems ?? []).filter(
    (item) => item.productId === expectedProductId,
  );

  if (matchingLineItems.length === 0) {
    throw new Error("Google Play purchase token did not match the requested product.");
  }

  const lineItem = matchingLineItems.reduce((latest, current) => {
    const latestTime = latest.expiryTime ? Date.parse(latest.expiryTime) : 0;
    const currentTime = current.expiryTime ? Date.parse(current.expiryTime) : 0;
    return currentTime > latestTime ? current : latest;
  });

  if (!lineItem.expiryTime || Number.isNaN(Date.parse(lineItem.expiryTime))) {
    throw new Error("Google Play response did not include a valid expiryTime.");
  }

  const expiresAtMs = Date.parse(lineItem.expiryTime);
  const hasActiveEntitlement =
    expiresAtMs > Date.now() &&
    ACTIVE_SUBSCRIPTION_STATES.has(purchase.subscriptionState ?? "");

  if (!hasActiveEntitlement) {
    throw new Error(
      `Subscription is not currently active (${purchase.subscriptionState ?? "unknown_state"}).`,
    );
  }

  return {
    isSubscribed: true,
    expiresAt: new Date(expiresAtMs).toISOString(),
    productId: lineItem.productId ?? expectedProductId,
    acknowledgementState: purchase.acknowledgementState ?? null,
    subscriptionState: purchase.subscriptionState ?? null,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Auth — must be a logged-in user
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // Resolve user from JWT
    const userClient = createClient(
      SUPABASE_URL,
      SUPABASE_ANON_KEY,
      { global: { headers: { Authorization: authHeader } } },
    );
    const {
      data: { user },
      error: userError,
    } = await userClient.auth.getUser();
    if (userError || !user) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    const body = await req.json().catch(() => ({}));
    const { purchase_token, product_id } = body as {
      purchase_token: string;
      product_id: string;
    };

    if (!purchase_token || !product_id) {
      return jsonResponse({ error: "Missing purchase_token or product_id" }, 400);
    }

    if (!VALID_PRODUCT_IDS.has(product_id)) {
      return jsonResponse({ error: "Invalid product_id" }, 400);
    }

    const verifiedPurchase = await verifyWithGooglePlay(purchase_token, product_id);

    const { error: upsertError } = await supabase
      .from("user_subscriptions")
      .upsert(
        {
          user_id: user.id,
          is_subscribed: verifiedPurchase.isSubscribed,
          subscription_product_id: verifiedPurchase.productId,
          subscription_expires_at: verifiedPurchase.expiresAt,
          purchase_token,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" },
      );

    if (upsertError) {
      console.error("upsert error", upsertError);
      return jsonResponse({ error: "Failed to save subscription" }, 500);
    }

    return jsonResponse({
      success: true,
      expires_at: verifiedPurchase.expiresAt,
      acknowledgement_state: verifiedPurchase.acknowledgementState,
      subscription_state: verifiedPurchase.subscriptionState,
    });
  } catch (err) {
    console.error("verify_purchase error", err);
    const message = err instanceof Error ? err.message : "Internal server error";
    const status =
      message.includes("not currently active") ||
      message.includes("did not match the requested product")
        ? 402
        : 500;
    return jsonResponse({ error: message }, status);
  }
});
