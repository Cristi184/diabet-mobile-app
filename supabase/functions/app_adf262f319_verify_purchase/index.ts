/**
 * Verifies a Google Play subscription purchase and updates the user's
 * subscription status in user_subscriptions.
 *
 * Body: { purchase_token: string; product_id: string }
 *
 * In production, replace the TODO section with a real Google Play
 * Developer API verification call using the GOOGLE_PLAY_SERVICE_ACCOUNT_KEY secret.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const VALID_PRODUCT_IDS = new Set([
  "com.crosty342.glucontrol.ai_monthly",
  "com.crosty342.glucontrol.ai_yearly",
]);

const SUBSCRIPTION_DURATIONS_MS: Record<string, number> = {
  "com.crosty342.glucontrol.ai_monthly": 30 * 24 * 60 * 60 * 1000,
  "com.crosty342.glucontrol.ai_yearly": 365 * 24 * 60 * 60 * 1000,
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "authorization, content-type",
      },
    });
  }

  try {
    // Auth — must be a logged-in user
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
      });
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // Resolve user from JWT
    const userClient = createClient(
      SUPABASE_URL,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const {
      data: { user },
      error: userError,
    } = await userClient.auth.getUser();
    if (userError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
      });
    }

    const body = await req.json();
    const { purchase_token, product_id } = body as {
      purchase_token: string;
      product_id: string;
    };

    if (!purchase_token || !product_id) {
      return new Response(
        JSON.stringify({ error: "Missing purchase_token or product_id" }),
        { status: 400 },
      );
    }

    if (!VALID_PRODUCT_IDS.has(product_id)) {
      return new Response(
        JSON.stringify({ error: "Invalid product_id" }),
        { status: 400 },
      );
    }

    // TODO: verify purchase_token with Google Play Developer API
    // const googleVerified = await verifyWithGooglePlay(purchase_token, product_id);
    // if (!googleVerified) return new Response(JSON.stringify({ error: "Purchase not verified" }), { status: 402 });

    const durationMs = SUBSCRIPTION_DURATIONS_MS[product_id] ?? 30 * 24 * 60 * 60 * 1000;
    const expiresAt = new Date(Date.now() + durationMs).toISOString();

    const { error: upsertError } = await supabase
      .from("user_subscriptions")
      .upsert(
        {
          user_id: user.id,
          is_subscribed: true,
          subscription_product_id: product_id,
          subscription_expires_at: expiresAt,
          purchase_token,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" },
      );

    if (upsertError) {
      console.error("upsert error", upsertError);
      return new Response(
        JSON.stringify({ error: "Failed to save subscription" }),
        { status: 500 },
      );
    }

    return new Response(
      JSON.stringify({ success: true, expires_at: expiresAt }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  } catch (err) {
    console.error("verify_purchase error", err);
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
    });
  }
});
