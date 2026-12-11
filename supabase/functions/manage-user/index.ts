import { createClient } from "npm:@supabase/supabase-js@2";

const origin = Deno.env.get("APP_ORIGIN") ?? "";
const cors = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
};

type Input = {
  action?: "update" | "reset_password" | "delete";
  user_id?: string;
  branch_id?: string;
  full_name?: string;
  email?: string;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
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

  const { data: actor, error: actorError } = await admin.from("profiles")
    .select("system_role,is_active").eq("id", authData.user.id).maybeSingle();
  if (actorError || !actor?.is_active) return json({ error: "Active account required" }, 403);

  let input: Input;
  try { input = await req.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }
  const action = input.action;
  const targetId = input.user_id;
  const branchId = input.branch_id;
  if (!action || !["update", "reset_password", "delete"].includes(action) || !targetId || !branchId) {
    return json({ error: "Action, target account and institution are required" }, 400);
  }
  if (targetId === authData.user.id) return json({ error: "You cannot manage your own account from this screen" }, 403);

  const { data: target, error: targetError } = await admin.from("profiles")
    .select("id,email,full_name,system_role,is_active").eq("id", targetId).maybeSingle();
  if (targetError || !target || target.system_role === "director") {
    return json({ error: "Target account was not found or cannot be managed" }, 404);
  }

  const { data: targetMemberships, error: membershipsError } = await admin.from("branch_memberships")
    .select("id,branch_id,role,is_active").eq("user_id", targetId);
  if (membershipsError || !targetMemberships?.length) return json({ error: "Target institution access was not found" }, 404);
  const isDirector = actor.system_role === "director";
  const targetMembership = isDirector
    ? targetMemberships.find((m) => m.is_active) ?? targetMemberships[0]
    : targetMemberships.find((m) => m.branch_id === branchId);
  if (!targetMembership) return json({ error: "Target account is not assigned to an institution" }, 403);

  if (!isDirector) {
    const { data: managerMembership } = await admin.from("branch_memberships")
      .select("id").eq("user_id", authData.user.id).eq("branch_id", branchId)
      .eq("role", "branch_manager").eq("is_active", true).maybeSingle();
    const allowedTarget = ["teacher", "student", "parent"].includes(targetMembership.role);
    const allInSameBranch = targetMemberships.every((m) => m.branch_id === branchId);
    if (!managerMembership || !allowedTarget || !allInSameBranch) {
      return json({ error: "Branch managers may manage only Teacher, Student or Parent accounts belonging exclusively to their own institution" }, 403);
    }
  }

  if (action === "reset_password") {
    const { error } = await admin.auth.resetPasswordForEmail(target.email, {
      redirectTo: origin ? origin + "/" : undefined
    });
    if (error) return json({ error: error.message }, 400);
    return json({ sent: true, email: target.email });
  }

  if (action === "update") {
    const fullName = input.full_name?.trim();
    const email = input.email?.trim().toLowerCase();
    if (!fullName || !email || !email.includes("@")) {
      return json({ error: "A valid email address and full name are required" }, 400);
    }
    const requestedBranchId = branchId;
    if (isDirector) {
      const { data: destination, error: destinationError } = await admin.from("branches")
        .select("id").eq("id", requestedBranchId).eq("is_active", true).maybeSingle();
      if (destinationError || !destination) return json({ error: "Select a valid active institution" }, 400);
    } else if (requestedBranchId !== targetMembership.branch_id) {
      return json({ error: "Branch Managers cannot move accounts between institutions" }, 403);
    }

    const { error: authUpdateError } = await admin.auth.admin.updateUserById(targetId, {
      email,
      email_confirm: true,
      user_metadata: { full_name: fullName }
    });
    if (authUpdateError) return json({ error: authUpdateError.message }, 400);
    const { error: profileUpdateError } = await admin.from("profiles")
      .update({ full_name: fullName, email }).eq("id", targetId);
    if (profileUpdateError) return json({ error: "Auth account updated, but profile update failed: " + profileUpdateError.message }, 500);
    if (requestedBranchId !== targetMembership.branch_id) {
      const { error: membershipMoveError } = await admin.from("branch_memberships")
        .update({ branch_id: requestedBranchId }).eq("id", targetMembership.id);
      if (membershipMoveError) return json({ error: "Account details updated, but institution change failed: " + membershipMoveError.message }, 500);
      const targetTable = targetMembership.role === "teacher" ? "teachers" : targetMembership.role === "student" ? "students" : null;
      if (targetTable) {
        const { error: linkedRecordError } = await admin.from(targetTable)
          .update({ branch_id: requestedBranchId }).eq("user_id", targetId);
        if (linkedRecordError) return json({ error: "Institution membership moved, but linked " + targetTable + " record update failed: " + linkedRecordError.message }, 500);
      }
    }
    return json({ updated: true, user_id: targetId, full_name: fullName, email, branch_id: requestedBranchId });
  }

  const { error: deleteError } = await admin.auth.admin.deleteUser(targetId);
  if (deleteError) return json({ error: deleteError.message }, 400);
  return json({ deleted: true, user_id: targetId });
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" }
  });
}
