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

type Input = {
  action?: "update" | "reset_password" | "delete";
  user_id?: string;
  branch_id?: string;
  current_branch_id?: string;
  full_name?: string;
  email?: string;
  password?: string;
};

Deno.serve(async (req) => {
  const origin = resolveAllowedOrigin(req);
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

  let input: Input;
  try { input = await req.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }

  const action = input.action;
  const targetId = input.user_id;
  const branchId = input.branch_id;
  const currentBranchId = input.current_branch_id || branchId;
  if (!action || !["update", "reset_password", "delete"].includes(action) || !targetId || !branchId) {
    return json({ error: "Action, target account and institution are required" }, 400);
  }
  if (targetId === authData.user.id) return json({ error: "You cannot manage your own account from this screen" }, 403);

  const { data: target, error: targetError } = await admin
    .from("profiles")
    .select("id,email,full_name,system_role,is_active")
    .eq("id", targetId)
    .maybeSingle();
  if (targetError || !target || target.system_role === "director") {
    return json({ error: "Target account was not found or cannot be managed" }, 404);
  }

  const { data: targetMemberships, error: membershipsError } = await admin
    .from("branch_memberships")
    .select("id,branch_id,role,is_active")
    .eq("user_id", targetId);
  if (membershipsError || !targetMemberships?.length) {
    return json({ error: "Target institution access was not found" }, 404);
  }

  const isDirector = actor.system_role === "director";
  const targetMembership = isDirector
    ? targetMemberships.find((m) => m.branch_id === currentBranchId) ??
      targetMemberships.find((m) => m.is_active) ??
      targetMemberships[0]
    : targetMemberships.find((m) => m.branch_id === branchId);
  if (!targetMembership) return json({ error: "Target account is not assigned to an institution" }, 403);

  if (!isDirector) {
    const { data: managerMembership } = await admin
      .from("branch_memberships")
      .select("id")
      .eq("user_id", authData.user.id)
      .eq("branch_id", branchId)
      .eq("role", "branch_manager")
      .eq("is_active", true)
      .maybeSingle();
    const allowedTarget = ["teacher", "student", "parent"].includes(targetMembership.role);
    const allInSameBranch = targetMemberships.every((m) => m.branch_id === branchId);
    if (!managerMembership || !allowedTarget || !allInSameBranch) {
      return json({
        error: "Branch managers may manage only Teacher, Student or Parent accounts belonging exclusively to their own institution"
      }, 403);
    }
  }

  if (action === "reset_password") {
    const rawPassword = typeof input.password === "string" ? input.password.trim() : "";
    if (rawPassword) {
      if (rawPassword.length < 10) {
        return json({ error: "New password must be at least 10 characters" }, 400);
      }
      const { data: existingAuth } = await admin.auth.admin.getUserById(targetId);
      const { error } = await admin.auth.admin.updateUserById(targetId, {
        password: rawPassword,
        email_confirm: true,
        user_metadata: {
          ...(existingAuth?.user?.user_metadata ?? {}),
          full_name: target.full_name,
          must_change_password: true
        }
      });
      if (error) return json({ error: error.message }, 400);

      await Promise.all([
        admin.from("notifications").insert({
          branch_id: targetMembership.branch_id,
          recipient_user_id: targetId,
          title: "Password reset by administrator",
          body: "An administrator set a temporary password for your account. You will be asked to choose a new personal password on your next sign-in."
        }),
        admin.from("audit_logs").insert({
          actor_user_id: authData.user.id,
          branch_id: targetMembership.branch_id,
          action: "RESET_PASSWORD",
          table_name: "profiles",
          record_id: targetId,
          old_data: { email: target.email },
          new_data: { email: target.email, must_change_password: true, mode: "admin_temporary_password" }
        })
      ]).catch(() => {});

      return json({ updated: true, sent: false, email: target.email });
    }

    const { error } = await admin.auth.resetPasswordForEmail(target.email, {
      redirectTo: origin ? origin + "/" : undefined
    });
    if (error) return json({ error: error.message }, 400);

    try {
      await admin.from("audit_logs").insert({
        actor_user_id: authData.user.id,
        branch_id: targetMembership.branch_id,
        action: "RESET_PASSWORD_EMAIL",
        table_name: "profiles",
        record_id: targetId,
        new_data: { email: target.email }
      });
    } catch { /* ignore audit error */ }

    return json({ sent: true, updated: false, email: target.email });
  }

  if (action === "update") {
    const fullName = input.full_name?.trim();
    const email = input.email?.trim().toLowerCase();
    if (!fullName || !email || !email.includes("@")) {
      return json({ error: "A valid email address and full name are required" }, 400);
    }

    const requestedBranchId = branchId;
    if (isDirector) {
      const { data: destination, error: destinationError } = await admin
        .from("branches")
        .select("id")
        .eq("id", requestedBranchId)
        .eq("is_active", true)
        .maybeSingle();
      if (destinationError || !destination) return json({ error: "Select a valid active institution" }, 400);
    } else if (requestedBranchId !== targetMembership.branch_id) {
      return json({ error: "Branch Managers cannot move accounts between institutions" }, 403);
    }

    const oldEmail = target.email?.trim().toLowerCase() ?? "";
    const emailChanged = email !== oldEmail;
    const { data: existingAuth } = await admin.auth.admin.getUserById(targetId);
    const { error: authUpdateError } = await admin.auth.admin.updateUserById(targetId, {
      email,
      email_confirm: true,
      user_metadata: { ...(existingAuth?.user?.user_metadata ?? {}), full_name: fullName }
    });
    if (authUpdateError) return json({ error: authUpdateError.message }, 400);

    const { error: profileUpdateError } = await admin
      .from("profiles")
      .update({ full_name: fullName, email })
      .eq("id", targetId);
    if (profileUpdateError) {
      return json({ error: "Auth account updated, but profile update failed: " + profileUpdateError.message }, 500);
    }

    if (requestedBranchId !== targetMembership.branch_id) {
      const { error: membershipMoveError } = await admin
        .from("branch_memberships")
        .update({ branch_id: requestedBranchId })
        .eq("id", targetMembership.id);
      if (membershipMoveError) {
        return json({ error: "Account details updated, but institution change failed: " + membershipMoveError.message }, 500);
      }
      const targetTable = targetMembership.role === "teacher" ? "teachers" : targetMembership.role === "student" ? "students" : null;
      if (targetTable) {
        const userColumn = targetTable === "students" ? "linked_user_id" : "user_id";
        const { error: linkedRecordError } = await admin
          .from(targetTable)
          .update({ branch_id: requestedBranchId })
          .eq(userColumn, targetId)
          .eq("branch_id", targetMembership.branch_id);
        if (linkedRecordError) {
          return json({
            error: "Institution membership moved, but linked " + targetTable + " record update failed: " + linkedRecordError.message
          }, 500);
        }
      }
    }

    await Promise.all([
      emailChanged
        ? admin.from("notifications").insert({
            branch_id: requestedBranchId,
            recipient_user_id: targetId,
            title: "Account email updated by administrator",
            body: `Your sign-in email was changed from ${oldEmail || "(none)"} to ${email}. If you did not expect this change, contact the Director immediately.`
          })
        : Promise.resolve(),
      admin.from("audit_logs").insert({
        actor_user_id: authData.user.id,
        branch_id: requestedBranchId,
        action: "UPDATE",
        table_name: "profiles",
        record_id: targetId,
        old_data: { full_name: target.full_name, email: target.email, branch_id: targetMembership.branch_id },
        new_data: { full_name: fullName, email, branch_id: requestedBranchId, email_changed: emailChanged }
      })
    ]).catch(() => {});

    return json({ updated: true, user_id: targetId, full_name: fullName, email, branch_id: requestedBranchId });
  }

  const { error: deleteError } = await admin.auth.admin.deleteUser(targetId);
  if (deleteError) return json({ error: deleteError.message }, 400);

  try {
    await admin.from("audit_logs").insert({
      actor_user_id: authData.user.id,
      branch_id: targetMembership.branch_id,
      action: "DELETE",
      table_name: "profiles",
      record_id: targetId,
      old_data: { full_name: target.full_name, email: target.email, role: targetMembership.role }
    });
  } catch { /* ignore audit error */ }

  return json({ deleted: true, user_id: targetId });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "Unexpected server error" }, 500);
  }
});
