import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(withAuth("admin", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Not authenticated");

    const token = authHeader.replace("Bearer ", "");
    const { data: { user: caller } } = await supabaseAdmin.auth.getUser(token);
    if (!caller) throw new Error("Invalid token");

    const { user_id, email, password, full_name, self_password_change } = await req.json();

    // Self password change - any authenticated user can change their own password
    if (self_password_change) {
      if (caller.id !== user_id) throw new Error("Só é possível alterar sua própria senha");
      const updateData: any = {};
      if (password) updateData.password = password;
      const { error } = await supabaseAdmin.auth.admin.updateUserById(user_id, updateData);
      if (error) throw error;
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Admin-only operations
    const { data: roles } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", caller.id)
      .eq("role", "admin");
    if (!roles || roles.length === 0) throw new Error("Only admins can update users");

    if (!user_id) throw new Error("user_id is required");

    // Administradores só podem ser alterados (e-mail/senha) pelo super admin ou por eles mesmos.
    if (caller.id !== user_id) {
      const { data: targetRoles } = await supabaseAdmin.from("user_roles").select("role").eq("user_id", user_id).in("role", ["admin", "superadmin"]);
      if (targetRoles && targetRoles.length > 0) {
        const { data: sup } = await supabaseAdmin.from("user_roles").select("role").eq("user_id", caller.id).eq("role", "superadmin");
        if (!sup || sup.length === 0) throw new Error("Somente o super admin pode alterar um administrador");
      }
    }

    // Update auth user (email, password)
    const authUpdate: any = {};
    if (email) authUpdate.email = email;
    if (password) authUpdate.password = password;

    if (Object.keys(authUpdate).length > 0) {
      if (email) authUpdate.email_confirm = true;
      const { error } = await supabaseAdmin.auth.admin.updateUserById(user_id, authUpdate);
      if (error) throw error;
    }

    // Update profile (full_name, email)
    const profileUpdate: any = {};
    if (full_name !== undefined) profileUpdate.full_name = full_name;
    if (email) profileUpdate.email = email;

    if (Object.keys(profileUpdate).length > 0) {
      const { error } = await supabaseAdmin
        .from("profiles")
        .update(profileUpdate)
        .eq("id", user_id);
      if (error) throw error;
    }

    return new Response(JSON.stringify({ success: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return new Response(JSON.stringify({ error: msg }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));
