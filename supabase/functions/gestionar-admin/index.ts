// =====================================================================
//  Edge Function: gestionar-admin
//  La usa la administración general para crear, editar y quitar
//  administradores desde la app (sin entrar a Supabase).
//
//  Cómo instalarla (desde el navegador):
//  Supabase → Edge Functions → "Deploy a new function" → "Via Editor"
//  → nombre: gestionar-admin → pegar este archivo completo → Deploy.
//  Las claves SUPABASE_URL, SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY
//  ya vienen cargadas en Supabase: no hay que configurar nada más.
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2.119.2";

// Dominio interno para los usuarios (tiene que coincidir con config.js)
const DOMINIO = Deno.env.get("DOMINIO_USUARIOS") ?? "escrutinio.local";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const responder = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return responder({ error: "Método no permitido" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  // 1. ¿Quién hace el pedido?
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return responder({ error: "Iniciá sesión de nuevo." }, 401);
  const publico = createClient(url, anon);
  const { data: quien, error: errQuien } = await publico.auth.getUser(token);
  if (errQuien || !quien?.user) return responder({ error: "Tu sesión venció. Iniciá sesión de nuevo." }, 401);

  // 2. ¿Es administración general?
  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: yo } = await admin.from("admins").select("es_general").eq("user_id", quien.user.id).maybeSingle();
  if (!yo?.es_general) return responder({ error: "Solo la administración general puede gestionar administradores." }, 403);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return responder({ error: "Pedido inválido." }, 400); }

  const validarSecciones = async (secciones: unknown): Promise<string[] | string> => {
    if (!Array.isArray(secciones) || secciones.length === 0) return "Elegí al menos una sección.";
    const lista = [...new Set(secciones.map(String))];
    const { data } = await admin.from("secciones").select("nombre").in("nombre", lista);
    if ((data ?? []).length !== lista.length) return "Hay secciones que no existen.";
    return lista;
  };

  try {
    switch (body.accion) {
      // ---------------- crear administrador
      case "crear": {
        const usuario = String(body.usuario ?? "").trim().toLowerCase();
        const nombre = String(body.nombre ?? "").trim();
        const clave = String(body.clave ?? "");
        const esGeneral = body.es_general === true;
        if (!/^[a-z0-9._-]{3,30}$/.test(usuario)) return responder({ error: "El usuario debe tener entre 3 y 30 letras, números, puntos o guiones, sin espacios." }, 400);
        if (nombre.length < 3) return responder({ error: "Poné un nombre de al menos 3 letras." }, 400);
        if (clave.length < 8) return responder({ error: "La contraseña debe tener al menos 8 caracteres." }, 400);
        let secciones: string[] = [];
        if (!esGeneral) {
          const s = await validarSecciones(body.secciones);
          if (typeof s === "string") return responder({ error: s }, 400);
          secciones = s;
        }
        const { data: existe } = await admin.from("admins").select("user_id").eq("usuario", usuario).maybeSingle();
        if (existe) return responder({ error: "Ese usuario ya existe." }, 400);

        const { data: creado, error } = await admin.auth.admin.createUser({
          email: `${usuario}@${DOMINIO}`, password: clave, email_confirm: true, user_metadata: { nombre },
        });
        if (error || !creado?.user) return responder({ error: "No se pudo crear el usuario: " + (error?.message ?? "error desconocido") }, 400);

        const uid = creado.user.id;
        const { error: e1 } = await admin.from("admins").insert({ user_id: uid, usuario, nombre, es_general: esGeneral });
        if (e1) { await admin.auth.admin.deleteUser(uid); return responder({ error: "No se pudo guardar el administrador." }, 500); }
        if (secciones.length) {
          const { error: e2 } = await admin.from("admin_secciones").insert(secciones.map((s) => ({ user_id: uid, seccion: s })));
          if (e2) { await admin.auth.admin.deleteUser(uid); return responder({ error: "No se pudieron guardar las secciones." }, 500); }
        }
        return responder({ ok: true, user_id: uid });
      }

      // ---------------- cambiar secciones
      case "secciones": {
        const uid = String(body.user_id ?? "");
        const s = await validarSecciones(body.secciones);
        if (typeof s === "string") return responder({ error: s }, 400);
        await admin.from("admin_secciones").delete().eq("user_id", uid);
        const { error } = await admin.from("admin_secciones").insert(s.map((x) => ({ user_id: uid, seccion: x })));
        if (error) return responder({ error: "No se pudieron guardar las secciones." }, 500);
        return responder({ ok: true });
      }

      // ---------------- cambiar contraseña
      case "clave": {
        const uid = String(body.user_id ?? "");
        const clave = String(body.clave ?? "");
        if (clave.length < 8) return responder({ error: "La contraseña debe tener al menos 8 caracteres." }, 400);
        const { error } = await admin.auth.admin.updateUserById(uid, { password: clave });
        if (error) return responder({ error: "No se pudo cambiar la contraseña." }, 500);
        return responder({ ok: true });
      }

      // ---------------- quitar administrador
      case "eliminar": {
        const uid = String(body.user_id ?? "");
        if (uid === quien.user.id) return responder({ error: "No podés quitarte a vos mismo." }, 400);
        const { error } = await admin.auth.admin.deleteUser(uid); // borra también admins y admin_secciones
        if (error) return responder({ error: "No se pudo quitar el administrador." }, 500);
        return responder({ ok: true });
      }

      default:
        return responder({ error: "Acción desconocida." }, 400);
    }
  } catch (e) {
    return responder({ error: "Error inesperado: " + (e instanceof Error ? e.message : String(e)) }, 500);
  }
});
