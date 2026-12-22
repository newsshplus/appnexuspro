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

    // Verify caller is admin
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Not authenticated");
    
    const token = authHeader.replace("Bearer ", "");
    const { data: { user: caller } } = await supabaseAdmin.auth.getUser(token);
    if (!caller) throw new Error("Invalid token");

    // Check if caller is admin
    const { data: roles } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", caller.id)
      .eq("role", "admin");
    
    if (!roles || roles.length === 0) throw new Error("Only admins can create users");

    // O corpo é lido uma única vez: `req.json()` consome o stream, então uma
    // segunda chamada lançaria "Body has already been consumed".
    const payload = await req.json();
    const { email, password, full_name, role, menu_permissions, seller_name } = payload;
    if (role && !["admin", "user", "financeiro", "gerente", "marketing", "seller"].includes(String(role))) {
      throw new Error("Perfil inválido");
    }
    // Somente o super admin cria outros administradores.
    if (role === "admin") {
      const { data: sup } = await supabaseAdmin.from("user_roles").select("role").eq("user_id", caller.id).eq("role", "superadmin");
      if (!sup || sup.length === 0) throw new Error("Somente o super admin pode criar administradores");
    }

    // O Admin envia `category_ids` (array), mas `seller_assignments.category_id`
    // é um único uuid. Ler apenas `category_id` descartava todas as categorias
    // do vendedor silenciosamente — ele ficava sem restrição de categoria.
    // Aceitamos as duas formas e registramos o que não coube no schema.
    const rawIds = payload.category_ids ?? payload.category_id;
    let categoryId: string | null = null;
    let ignoredCategories: string[] = [];

    if (Array.isArray(rawIds) && rawIds.length > 0) {
      categoryId = String(rawIds[0]);
      ignoredCategories = rawIds.slice(1).map(String);
    } else if (typeof rawIds === "string" && rawIds.trim() !== "") {
      categoryId = rawIds;
    }

    // Create user
    const { data: newUser, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name },
    });
    if (createError) throw createError;

    const userId = newUser.user.id;

    // Assign role
    if (role) {
      // CRM, bolsão e telefonia só aceitam como responsável quem tem também o papel "seller".
      const { error: roleError } = await supabaseAdmin.from("user_roles").insert({ user_id: userId, role });
      if (roleError) throw new Error(`Usuário criado, mas sem perfil: ${roleError.message}`);
      if (seller_name && role === "user") {
        const { error: sellerError } = await supabaseAdmin.from("user_roles").insert({ user_id: userId, role: "seller" });
        if (sellerError) console.warn("[create-user] papel seller não gravado:", sellerError.message);
      }
    }

    // Set menu permissions
    if (menu_permissions && Array.isArray(menu_permissions)) {
      const perms = menu_permissions.map((p: { menu_key: string; allowed: boolean }) => ({
        user_id: userId,
        menu_key: p.menu_key,
        allowed: p.allowed,
      }));
      if (perms.length > 0) {
        await supabaseAdmin.from("user_menu_permissions").insert(perms);
      }
    }

    // Create seller assignment if provided
    if (seller_name) {
      const { error: assignError } = await supabaseAdmin.from("seller_assignments").insert({
        user_id: userId,
        seller_name,
        category_id: categoryId,
      });
      if (assignError) throw assignError;

      // O usuário já foi criado no auth; uma falha aqui deixaria ele sem papel
      // nem permissões. Sinalizar o admin permite corrigir sem refazer tudo.
      if (ignoredCategories.length > 0) {
        console.warn(
          `[create-user] ${ignoredCategories.length} categoria(s) ignorada(s) para ${email}: ` +
          "seller_assignments.category_id aceita apenas uma. Amplie o schema se precisar de múltiplas."
        );
      }
    }

    return new Response(
      JSON.stringify({
        user: newUser.user,
        user_id: userId,
        category_id: categoryId,
        ignored_category_ids: ignoredCategories,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return new Response(JSON.stringify({ error: msg }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));
