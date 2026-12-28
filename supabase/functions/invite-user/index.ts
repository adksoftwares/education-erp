import { createClient } from "npm:@supabase/supabase-js@2";

const DEFAULT_ORIGINS = [
  "https://education-erp-xi.vercel.app",
  "https://education-erp-adk9.vercel.app",
  "http://localhost:5173",
  "http://127.0.0.1:5173"
];
const PREVIEW_ORIGIN_RE = /^https:\/\/education-[a-z0-9-]+-adk9\.vercel\.app$/;

function resolveAllowedOrigin(req: Request) {
  const configured = (Deno.env.get("APP_ORIGIN") ?? "")
    .split(",")
    .map((s) => s.trim().replace(/\/$/, ""))
    .filter(Boolean);
  const allowlist = new Set([...DEFAULT_ORIGINS, ...configured]);
  const origin = (req.headers.get("Origin") ?? "").trim().replace(/\/$/, "");
  if (origin && (allowlist.has(origin) || PREVIEW_ORIGIN_RE.test(origin))) return origin;
  return configured[0] ?? DEFAULT_ORIGINS[0];
}

function corsHeaders(req: Request) {
  return {
    "Access-Control-Allow-Origin": resolveAllowedOrigin(req),
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin"
  };
}

Deno.serve(async (req) => {
  const cors = corsHeaders(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, "Content-Type": "application/json" }
    });

  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "Function secrets are not configured" }, 500);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const caller = createClient(url, anonKey, { auth: { persistSession: false } });
  const { data: authData, error: authError } = await caller.auth.getUser(authHeader.slice(7));
  if (authError || !authData.user) return json({ error: "Invalid session" }, 401);

  const { data: actor, error: actorError } = await admin
    .from("profiles")
    .select("system_role,is_active")
    .eq("id", authData.user.id)
    .maybeSingle();
  if (actorError || !actor?.is_active) return json({ error: "Active account required" }, 403);

  let input: { email?: string; full_name?: string; branch_id?: string; role?: string; password?: string };
  try { input = await req.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }

  const email = input.email?.trim().toLowerCase();
  const fullName = input.full_name?.trim();
  const role = input.role;
  const branchId = input.branch_id;
  const rawPassword = typeof input.password === "string" ? input.password.trim() : "";
  const allowedRoles = ["branch_manager", "accountant", "teacher", "student", "parent"];
  if (!email || !fullName || !branchId || !role || !allowedRoles.includes(role)) {
    return json({ error: "Email, full name, branch and a valid branch role are required" }, 400);
  }
  if (rawPassword && rawPassword.length < 10) {
    return json({ error: "Initial password must be at least 10 characters" }, 400);
  }

  const { data: branch, error: branchError } = await admin
    .from("branches")
    .select("id,code")
    .eq("id", branchId)
    .eq("is_active", true)
    .maybeSingle();
  if (branchError || !branch) return json({ error: "Selected institution was not found or is inactive" }, 400);
  if (role === "accountant" && branch.code !== "GSIS") {
    return json({ error: "Accountant accounts are currently restricted to Good Shepherd International School" }, 400);
  }

  const isDirector = actor.system_role === "director";
  if (!isDirector) {
    const { data: managerMembership } = await admin
      .from("branch_memberships")
      .select("id")
      .eq("user_id", authData.user.id)
      .eq("branch_id", branchId)
      .eq("role", "branch_manager")
      .eq("is_active", true)
      .maybeSingle();
    if (!managerMembership || !["teacher", "student", "parent"].includes(role)) {
      return json({ error: "Branch managers may invite only Teacher, Student or Parent accounts for their own institution" }, 403);
    }
  }

  const { data: invitation, error: inviteError } = rawPassword
    ? await admin.auth.admin.createUser({
        email,
        password: rawPassword,
        email_confirm: true,
        user_metadata: { full_name: fullName, must_change_password: true }
      })
    : await admin.auth.admin.inviteUserByEmail(email, { data: { full_name: fullName } });
  if (inviteError || !invitation.user) {
    return json({ error: inviteError?.message ?? "Account creation failed" }, 400);
  }

  const userId = invitation.user.id;
  const { error: profileError } = await admin
    .from("profiles")
    .upsert({ id: userId, full_name: fullName, email, system_role: "user", is_active: true });
  if (profileError) {
    await admin.auth.admin.deleteUser(userId);
    return json({ error: "Unable to create user profile: " + profileError.message }, 500);
  }

  const { error: membershipError } = await admin
    .from("branch_memberships")
    .upsert({ user_id: userId, branch_id: branchId, role, is_active: true }, { onConflict: "user_id,branch_id,role" });
  if (membershipError) {
    await admin.from("profiles").delete().eq("id", userId);
    await admin.auth.admin.deleteUser(userId);
    return json({ error: "Unable to assign branch role: " + membershipError.message }, 500);
  }

  try {
    await admin.from("audit_logs").insert({
      actor_user_id: authData.user.id,
      branch_id: branchId,
      action: "INSERT",
      table_name: "profiles",
      record_id: userId,
      new_data: {
        email,
        full_name: fullName,
        role,
        branch_id: branchId,
        access_mode: rawPassword ? "initial_password_must_change" : "email_invite"
      }
    });
  } catch { /* ignore audit error */ }

  return json({
    invited: !rawPassword,
    created: Boolean(rawPassword),
    user_id: userId,
    email,
    full_name: fullName,
    role
  });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "Unexpected server error" }, 500);
  }
});
