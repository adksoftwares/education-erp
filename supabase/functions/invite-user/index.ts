import { createClient } from "npm:@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": Deno.env.get("APP_ORIGIN") ?? "", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);
  const url = Deno.env.get("SUPABASE_URL"), anonKey = Deno.env.get("SUPABASE_ANON_KEY"), serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "Function secrets are not configured" }, 500);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const caller = createClient(url, anonKey, { auth: { persistSession: false } });
  const { data: authData, error: authError } = await caller.auth.getUser(authHeader.slice(7));
  if (authError || !authData.user) return json({ error: "Invalid session" }, 401);
  const { data: actor, error: actorError } = await admin.from("profiles").select("system_role,is_active").eq("id", authData.user.id).maybeSingle();
  if (actorError || !actor?.is_active) return json({ error: "Active account required" }, 403);
  let input: { email?: string; full_name?: string; branch_id?: string; role?: string };
  try { input = await req.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }
  const email = input.email?.trim().toLowerCase(), fullName = input.full_name?.trim(), role = input.role, branchId = input.branch_id;
  const allowedRoles = ["branch_manager", "accountant", "teacher", "student", "parent"];
  if (!email || !fullName || !branchId || !role || !allowedRoles.includes(role)) return json({ error: "Email, full name, branch and a valid branch role are required" }, 400);
  const { data: branch, error: branchError } = await admin.from("branches").select("id,code").eq("id", branchId).eq("is_active", true).maybeSingle();
  if (branchError || !branch) return json({ error: "Selected institution was not found or is inactive" }, 400);
  if (role === "accountant" && branch.code !== "GSIS") return json({ error: "Accountant accounts are currently restricted to Good Shepherd International School" }, 400);
  const isDirector = actor.system_role === "director";
  if (!isDirector) {
    const { data: managerMembership } = await admin.from("branch_memberships")
      .select("id").eq("user_id", authData.user.id).eq("branch_id", branchId)
      .eq("role", "branch_manager").eq("is_active", true).maybeSingle();
    if (!managerMembership || !["teacher", "student", "parent"].includes(role)) {
      return json({ error: "Branch managers may invite only Teacher, Student or Parent accounts for their own institution" }, 403);
    }
  }

  const { data: invitation, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, { data: { full_name: fullName } });
  if (inviteError || !invitation.user) return json({ error: inviteError?.message ?? "Invitation failed" }, 400);
  const userId = invitation.user.id;
  const { error: profileError } = await admin.from("profiles").upsert({ id: userId, full_name: fullName, email, system_role: "user", is_active: true });
  if (profileError) { await admin.auth.admin.deleteUser(userId); return json({ error: "Unable to create user profile: " + profileError.message }, 500); }
  const { error: membershipError } = await admin.from("branch_memberships").upsert({ user_id: userId, branch_id: branchId, role, is_active: true }, { onConflict: "user_id,branch_id,role" });
  if (membershipError) { await admin.from("profiles").delete().eq("id", userId); await admin.auth.admin.deleteUser(userId); return json({ error: "Unable to assign branch role: " + membershipError.message }, 500); }
  return json({ invited: true, user_id: userId, email, full_name: fullName, role });
});
function json(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } }); }
