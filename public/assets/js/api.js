// Capa de datos: habla con Supabase o, si no está configurado, usa el MODO DEMO
import { CONFIG } from "./config.js";
import { local } from "./ui.js";

export const MODO_DEMO = !CONFIG.SUPABASE_URL || !CONFIG.SUPABASE_KEY;

// ---------- escuelas (archivo estático, rápido y sin consumir la base)
let _escuelas;
export function escuelas() {
  if (!_escuelas) _escuelas = fetch("data/escuelas.json").then((r) => { if (!r.ok) throw new Error("No se pudo cargar el listado de escuelas."); return r.json(); })
    .then((a) => a.map(([nombre, direccion, localidad, seccion, cue]) => ({ nombre, direccion, localidad, seccion, cue })));
  return _escuelas;
}
export const SECCIONES = ["Calamuchita", "Capital", "Colón", "Cruz del Eje", "General Roca", "General San Martín", "Ischilín", "Juárez Celman", "Marcos Juárez", "Minas", "Pocho", "Presidente Roque Sáenz Peña", "Punilla", "Río Cuarto", "Río Primero", "Río Seco", "Río Segundo", "San Alberto", "San Javier", "San Justo", "Santa María", "Sobremonte", "Tercero Arriba", "Totoral", "Tulumba", "Unión"];

// Traduce errores técnicos a mensajes claros
function mensaje(e) {
  const m = String(e?.message || e || "");
  if (/Failed to fetch|NetworkError|network|Load failed/i.test(m)) return "No hay conexión. Revisá la señal e intentá de nuevo: tus datos no se pierden.";
  if (/Invalid login credentials/i.test(m)) return "Usuario o contraseña incorrectos.";
  if (/JWT|session/i.test(m)) return "Tu sesión venció. Volvé a ingresar.";
  if (/exceeded the maximum allowed size|Payload too large/i.test(m)) return "La foto es demasiado pesada. Probá sacarla de nuevo.";
  if (/row-level security|permission denied/i.test(m)) return "No tenés permiso para hacer esto.";
  return m || "Ocurrió un error inesperado.";
}
const fallar = (e) => { throw new Error(mensaje(e)); };

// =====================================================================
//  SUPABASE
// =====================================================================
let _sb;
async function sb() {
  if (!_sb) {
    const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm");
    _sb = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "escrutinio-admin" } });
  }
  return _sb;
}

const supa = {
  async configPublica() { const s = await sb(); const { data, error } = await s.rpc("config_publica"); if (error) fallar(error); return data; },
  async agrupaciones(todas = false) {
    const s = await sb(); let q = s.from("agrupaciones").select("*").order("orden").order("id");
    if (!todas) q = q.eq("activa", true);
    const { data, error } = await q; if (error) fallar(error); return data;
  },
  async mesaCargada(n) { const s = await sb(); const { data, error } = await s.rpc("mesa_cargada", { p_mesa: n }); if (error) return false; return !!data; },
  async subirFoto(blob, mesa, ext) {
    const s = await sb();
    const path = `mesa-${mesa}/${crypto.randomUUID()}.${ext}`;
    const { error } = await s.storage.from("actas").upload(path, blob, { contentType: blob.type, upsert: false, cacheControl: "31536000" });
    if (error) fallar(error);
    return path;
  },
  async enviar(p) {
    const s = await sb();
    const { data, error } = await s.rpc("enviar_resultado", {
      p_mesa: p.mesa, p_escuela_cue: p.escuela_cue, p_escuela_manual: p.escuela_manual, p_fiscal_nombre: p.fiscal_nombre,
      p_fiscal_telefono: p.fiscal_telefono, p_electores: p.electores, p_votantes: p.votantes, p_sobres: p.sobres, p_votos: p.votos,
      p_blanco: p.blanco, p_nulos: p.nulos, p_recurridos: p.recurridos, p_impugnados: p.impugnados, p_comando: p.comando,
      p_foto_path: p.foto_path, p_observaciones: p.observaciones, p_pin: p.pin || null,
    });
    if (error) fallar(error);
    return data;
  },
  async login(usuario, clave) {
    const s = await sb();
    const u = usuario.trim().toLowerCase();
    const email = u.includes("@") ? u : `${u}@${CONFIG.DOMINIO_USUARIOS}`;
    const { error } = await s.auth.signInWithPassword({ email, password: clave });
    if (error) fallar(error);
    const p = await supa.perfil();
    if (!p) { await s.auth.signOut(); throw new Error("Este usuario no tiene acceso de administrador."); }
    return p;
  },
  async perfil() {
    const s = await sb();
    const { data: { session } } = await s.auth.getSession();
    if (!session) return null;
    const { data, error } = await s.rpc("mi_perfil");
    if (error) return null;
    return data;
  },
  async salir() { const s = await sb(); await s.auth.signOut(); },
  async resultados() {
    const s = await sb(); let todo = [];
    for (let i = 0; ; i += 1000) {
      const { data, error } = await s.from("resultados").select("*").order("mesa").range(i, i + 999);
      if (error) fallar(error);
      todo = todo.concat(data);
      if (data.length < 1000) break;
    }
    return todo;
  },
  async urlFoto(path) { const s = await sb(); const { data, error } = await s.storage.from("actas").createSignedUrl(path, 3600); if (error) fallar(error); return data.signedUrl; },
  async historial(mesa) { const s = await sb(); const { data, error } = await s.from("resultados_historial").select("*").eq("mesa", mesa).order("reemplazado_en", { ascending: false }); if (error) fallar(error); return data; },
  async verificar(mesa, verificada, nota) { const s = await sb(); const { error } = await s.rpc("verificar_mesa", { p_mesa: mesa, p_verificada: verificada, p_nota: nota }); if (error) fallar(error); },
  async borrarMesa(mesa) { const s = await sb(); const { error } = await s.from("resultados").delete().eq("mesa", mesa); if (error) fallar(error); },
  suscribir(cb) {
    let canal, cerrado = false;
    sb().then((s) => {
      if (cerrado) return;
      canal = s.channel("resultados-en-vivo").on("postgres_changes", { event: "*", schema: "public", table: "resultados" }, (p) => cb(p)).subscribe();
    });
    return () => { cerrado = true; if (canal) _sb.removeChannel(canal); };
  },
  async admins() {
    const s = await sb();
    const { data, error } = await s.from("admins").select("user_id,usuario,nombre,es_general,creado_en,admin_secciones(seccion)").order("es_general", { ascending: false }).order("nombre");
    if (error) fallar(error);
    return data.map((a) => ({ ...a, secciones: a.es_general ? ["*"] : a.admin_secciones.map((x) => x.seccion).sort() }));
  },
  async gestionarAdmin(body) {
    const s = await sb();
    const { data, error } = await s.functions.invoke("gestionar-admin", { body });
    if (error) {
      let m = error.message;
      try { const j = await error.context.json(); if (j?.error) m = j.error; } catch { /* sin detalle */ }
      if (/Failed to send|not found|404/i.test(m)) m = "Falta instalar la función gestionar-admin en Supabase (ver la guía, paso 5).";
      throw new Error(m);
    }
    if (data?.error) throw new Error(data.error);
    return data;
  },
  async config() { const s = await sb(); const { data, error } = await s.from("config").select("nombre_eleccion,carga_abierta,pin_carga,ultimo_ping").eq("id", 1).single(); if (error) fallar(error); return data; },
  async guardarConfig(c) { const s = await sb(); const { error } = await s.from("config").update(c).eq("id", 1); if (error) fallar(error); },
  async guardarAgrupacion(a) {
    const s = await sb();
    const fila = { numero: a.numero || null, nombre: a.nombre, color: a.color, orden: +a.orden || 0, activa: a.activa !== false };
    const { error } = a.id ? await s.from("agrupaciones").update(fila).eq("id", a.id) : await s.from("agrupaciones").insert(fila);
    if (error) fallar(error);
  },
};

// =====================================================================
//  MODO DEMO (sin Supabase): todo queda guardado en este navegador
// =====================================================================
const K = { res: "demo_resultados", hist: "demo_historial", adm: "demo_admins", cfg: "demo_config", agr: "demo_agrupaciones", ses: "demo_sesion" };
const fotosDemo = new Map();
const AGR0 = [
  { id: 1, numero: "Lista 101", nombre: "Agrupación A", color: "#0d2f48", orden: 1, activa: true },
  { id: 2, numero: "Lista 202", nombre: "Agrupación B", color: "#3785b6", orden: 2, activa: true },
  { id: 3, numero: "Lista 303", nombre: "Agrupación C", color: "#c8102e", orden: 3, activa: true },
  { id: 4, numero: "Lista 404", nombre: "Agrupación D", color: "#e8a317", orden: 4, activa: true },
];
const ADM0 = [
  { user_id: "u-general", usuario: "general", clave: "demo2026", nombre: "Administración general", es_general: true, secciones: ["*"] },
  { user_id: "u-capital", usuario: "capital", clave: "demo2026", nombre: "Coordinación Capital", es_general: false, secciones: ["Capital"] },
  { user_id: "u-sierras", usuario: "sierras", clave: "demo2026", nombre: "Coordinación Sierras", es_general: false, secciones: ["Colón", "Punilla", "Santa María"] },
  { user_id: "u-sur", usuario: "sur", clave: "demo2026", nombre: "Coordinación Sur", es_general: false, secciones: ["Río Cuarto", "Juárez Celman", "General Roca"] },
];
const espera = (ms = 250) => new Promise((r) => setTimeout(r, ms));
let semilla = 7;
const azar = () => (semilla = (semilla * 9301 + 49297) % 233280) / 233280;
const NOMBRES = ["Laura Gómez", "Martín Ruiz", "Sofía Díaz", "Diego Pérez", "Valeria Sosa", "Pablo Romero", "Carla Benítez", "Lucas Medina", "Ana Torres", "Jorge Molina", "Paula Ferreyra", "Nicolás Bustos"];

function filaFalsa(e, mesa, agr, t) {
  const electores = 320 + Math.floor(azar() * 40), votantes = Math.floor(electores * (0.66 + azar() * 0.12));
  const sobres = votantes + (azar() < 0.1 ? Math.floor(azar() * 5) - 1 : 0);
  const votos = {}; let resto = sobres;
  const rep = [0.34 + azar() * 0.06, 0.27 + azar() * 0.07, 0.14 + azar() * 0.05, 0.09 + azar() * 0.03];
  agr.forEach((a, i) => { const v = Math.floor(sobres * (rep[i] ?? 0.05)); votos[a.id] = v; resto -= v; });
  const nulos = Math.floor(resto * 0.25), recurridos = azar() < 0.2 ? 1 : 0, blanco = resto - nulos - recurridos + (azar() < 0.06 ? 3 : 0);
  const total = Object.values(votos).reduce((a, b) => a + b, 0) + blanco + nulos + recurridos;
  const ts = new Date(t || Date.now() - Math.floor(azar() * 5400000)).toISOString();
  return { mesa, escuela_cue: e.cue, escuela_nombre: e.nombre, escuela_direccion: e.direccion, escuela_localidad: e.localidad, seccion: e.seccion, escuela_manual: false,
    fiscal_nombre: NOMBRES[Math.floor(azar() * NOMBRES.length)], fiscal_telefono: "", electores, votantes, sobres, votos, blanco, nulos, recurridos, impugnados: 0, comando: 0, total,
    foto_path: "demo:" + mesa, observaciones: null, comprobante: "M" + mesa + "-" + Math.floor(azar() * 1e5).toString(36).toUpperCase(), verificada: azar() < 0.3, verificada_por: null, verificada_en: null,
    nota_admin: null, correcciones: 0, creado_en: ts, actualizado_en: ts };
}
async function datosDemo() {
  let r = local.get(K.res);
  if (!r) {
    const esc = await escuelas(), agr = local.get(K.agr, AGR0).filter((a) => a.activa);
    const plan = { Capital: 16, Colón: 5, Punilla: 5, "Santa María": 3, "Río Cuarto": 5, "San Justo": 4, "General San Martín": 3, "Juárez Celman": 2, "Río Segundo": 3, "Tercero Arriba": 2, Unión: 2, "Marcos Juárez": 2, "Cruz del Eje": 1 };
    const usadas = new Set(); r = [];
    for (const [sec, n] of Object.entries(plan)) {
      const pool = esc.filter((e) => e.seccion === sec);
      for (let i = 0; i < n; i++) {
        const e = pool[Math.floor(azar() * pool.length)];
        const base = sec === "Capital" ? 100 + Math.floor(azar() * 2900) : 3000 + Math.floor(azar() * 5800);
        const k = 1 + Math.floor(azar() * 3);
        for (let j = 0; j < k; j++) { const m = base + j; if (!usadas.has(m)) { usadas.add(m); r.push(filaFalsa(e, m, agr)); } }
      }
    }
    local.set(K.res, r);
  }
  return r;
}
function actaDemo(f, agr) {
  const c = document.createElement("canvas"); c.width = 900; c.height = 1200;
  const x = c.getContext("2d");
  x.fillStyle = "#f7f4ec"; x.fillRect(0, 0, 900, 1200);
  x.fillStyle = "#222"; x.font = "bold 34px sans-serif"; x.fillText("ACTA DE ESCRUTINIO", 60, 90);
  x.font = "22px sans-serif"; x.fillText(`${(f.escuela_nombre || "").slice(0, 44)} · Mesa ${f.mesa}`, 60, 140);
  const filas = [["Electores habilitados", f.electores], ["Votaron según padrón", f.votantes], ["Sobres en urna", f.sobres],
    ...agr.map((a) => [`${a.numero || ""} ${a.nombre}`, f.votos[a.id] ?? 0]), ["En blanco", f.blanco], ["Nulos", f.nulos], ["Recurridos", f.recurridos], ["TOTAL", f.total]];
  let y = 190; x.strokeStyle = "#999";
  filas.forEach(([a, b]) => { x.strokeRect(60, y, 780, 58); x.font = "24px sans-serif"; x.fillStyle = "#222"; x.fillText(a, 80, y + 38); x.font = "bold 30px 'Comic Sans MS',cursive"; x.fillStyle = "#1b3a8a"; x.fillText(String(b), 700, y + 40); y += 58; });
  x.fillStyle = "#222"; x.font = "20px sans-serif"; x.fillText("Firma presidente de mesa", 80, 1150); x.fillText("Firma fiscales", 560, 1150);
  x.strokeStyle = "#1b3a8a"; x.lineWidth = 3; x.beginPath(); x.moveTo(90, 1110); x.bezierCurveTo(150, 1060, 200, 1130, 280, 1085); x.moveTo(570, 1105); x.bezierCurveTo(620, 1070, 690, 1125, 760, 1080); x.stroke();
  return c.toDataURL("image/jpeg", 0.72);
}
const demo = {
  async configPublica() { await espera(150); const c = local.get(K.cfg, { nombre_eleccion: "Elecciones 2027 · Córdoba", carga_abierta: true, pin_carga: "" }); return { nombre_eleccion: c.nombre_eleccion, carga_abierta: c.carga_abierta, requiere_pin: !!c.pin_carga }; },
  async agrupaciones(todas = false) { const a = local.get(K.agr, AGR0); return todas ? a : a.filter((x) => x.activa); },
  async mesaCargada(n) { return (await datosDemo()).some((r) => r.mesa === n); },
  async subirFoto(blob, mesa, ext) {
    await espera(500);
    const path = `mesa-${mesa}/${crypto.randomUUID?.() || Date.now()}.${ext}`;
    fotosDemo.set(path, URL.createObjectURL(blob));
    try { const fr = new FileReader(); fr.onload = () => { try { sessionStorage.setItem("foto:" + path, fr.result); } catch { /* sin espacio */ } }; fr.readAsDataURL(blob); } catch { /* nada */ }
    return path;
  },
  async enviar(p) {
    await espera(500);
    const cfg = local.get(K.cfg, { carga_abierta: true, pin_carga: "" });
    if (!cfg.carga_abierta) throw new Error("La carga de resultados está cerrada por la administración.");
    if (cfg.pin_carga && p.pin !== cfg.pin_carga) throw new Error("El PIN de carga no es correcto.");
    const r = await datosDemo(), hist = local.get(K.hist, []);
    const prev = r.find((x) => x.mesa === p.mesa);
    let e;
    if (p.escuela_cue) { e = (await escuelas()).find((x) => x.cue === p.escuela_cue); if (!e) throw new Error("No se encontró la escuela elegida."); }
    else e = { cue: null, nombre: p.escuela_manual.nombre, direccion: p.escuela_manual.direccion, localidad: p.escuela_manual.localidad, seccion: p.escuela_manual.seccion };
    const total = Object.values(p.votos).reduce((a, b) => a + b, 0) + p.blanco + p.nulos + p.recurridos + p.impugnados + p.comando;
    const comprobante = "M" + p.mesa + "-" + Math.random().toString(36).slice(2, 7).toUpperCase();
    const ahora = new Date().toISOString();
    const fila = { mesa: p.mesa, escuela_cue: e.cue, escuela_nombre: e.nombre, escuela_direccion: e.direccion, escuela_localidad: e.localidad, seccion: e.seccion, escuela_manual: !p.escuela_cue,
      fiscal_nombre: p.fiscal_nombre, fiscal_telefono: p.fiscal_telefono, electores: p.electores, votantes: p.votantes, sobres: p.sobres, votos: p.votos, blanco: p.blanco, nulos: p.nulos,
      recurridos: p.recurridos, impugnados: p.impugnados, comando: p.comando, total, foto_path: p.foto_path, observaciones: p.observaciones, comprobante, verificada: false, verificada_por: null,
      verificada_en: null, nota_admin: null, correcciones: prev ? prev.correcciones + 1 : 0, creado_en: prev ? prev.creado_en : ahora, actualizado_en: ahora };
    if (prev) { hist.unshift({ id: Date.now(), mesa: p.mesa, seccion: prev.seccion, datos: prev, reemplazado_en: ahora }); local.set(K.hist, hist); }
    local.set(K.res, [...r.filter((x) => x.mesa !== p.mesa), fila]);
    return { comprobante, correccion: !!prev };
  },
  async login(usuario, clave) {
    await espera(300);
    const a = local.get(K.adm, ADM0).find((x) => x.usuario === usuario.trim().toLowerCase().split("@")[0] && x.clave === clave);
    if (!a) throw new Error("Usuario o contraseña incorrectos.");
    local.set(K.ses, a.user_id);
    return demo._perfil(a);
  },
  _perfil(a) { return { user_id: a.user_id, usuario: a.usuario, nombre: a.nombre, es_general: a.es_general, secciones: a.es_general ? SECCIONES : a.secciones }; },
  async perfil() { const id = local.get(K.ses); const a = id && local.get(K.adm, ADM0).find((x) => x.user_id === id); return a ? demo._perfil(a) : null; },
  async salir() { local.del(K.ses); },
  async resultados() { await espera(200); const p = await demo.perfil(); return (await datosDemo()).filter((r) => p.es_general || p.secciones.includes(r.seccion)).sort((a, b) => a.mesa - b.mesa); },
  async urlFoto(path) {
    if (fotosDemo.has(path)) return fotosDemo.get(path);
    try { const s = sessionStorage.getItem("foto:" + path); if (s) return s; } catch { /* nada */ }
    const f = (await datosDemo()).find((r) => r.foto_path === path) || (local.get(K.hist, []).find((h) => h.datos.foto_path === path) || {}).datos;
    const url = actaDemo(f, await demo.agrupaciones(true)); fotosDemo.set(path, url); return url;
  },
  async historial(mesa) { return local.get(K.hist, []).filter((h) => h.mesa === mesa); },
  async verificar(mesa, verificada, nota) {
    const p = await demo.perfil(), r = await datosDemo();
    local.set(K.res, r.map((x) => x.mesa === mesa ? { ...x, verificada, verificada_por: verificada ? p.usuario : null, verificada_en: verificada ? new Date().toISOString() : null, nota_admin: nota || null } : x));
  },
  async borrarMesa(mesa) { local.set(K.res, (await datosDemo()).filter((x) => x.mesa !== mesa)); },
  suscribir(cb) {
    const alCambiar = (e) => { if (e.key === K.res) cb({ eventType: "UPDATE" }); };
    addEventListener("storage", alCambiar);
    // simula cargas que llegan cada 30 segundos
    const t = setInterval(async () => {
      const p = await demo.perfil(); if (!p) return;
      const esc = (await escuelas()).filter((e) => p.secciones.includes(e.seccion));
      const r = await datosDemo(); let m;
      do { m = 100 + Math.floor(Math.random() * 8800); } while (r.some((x) => x.mesa === m));
      semilla = Math.floor(Math.random() * 233280);
      const fila = filaFalsa(esc[Math.floor(Math.random() * esc.length)], m, (await demo.agrupaciones()), Date.now());
      fila.verificada = false;
      local.set(K.res, [...r, fila]);
      cb({ eventType: "INSERT", new: fila });
    }, 30000);
    return () => { clearInterval(t); removeEventListener("storage", alCambiar); };
  },
  async admins() { return local.get(K.adm, ADM0).map(({ clave, ...a }) => a); },
  async gestionarAdmin(b) {
    await espera(300);
    let lista = local.get(K.adm, ADM0);
    if (b.accion === "crear") {
      const usuario = String(b.usuario || "").trim().toLowerCase();
      if (!/^[a-z0-9._-]{3,30}$/.test(usuario)) throw new Error("El usuario debe tener entre 3 y 30 letras, números, puntos o guiones, sin espacios.");
      if ((b.nombre || "").trim().length < 3) throw new Error("Poné un nombre de al menos 3 letras.");
      if ((b.clave || "").length < 8) throw new Error("La contraseña debe tener al menos 8 caracteres.");
      if (!b.es_general && !(b.secciones || []).length) throw new Error("Elegí al menos una sección.");
      if (lista.some((a) => a.usuario === usuario)) throw new Error("Ese usuario ya existe.");
      lista.push({ user_id: "u-" + Date.now(), usuario, clave: b.clave, nombre: b.nombre.trim(), es_general: !!b.es_general, secciones: b.es_general ? ["*"] : b.secciones });
    } else if (b.accion === "secciones") {
      if (!(b.secciones || []).length) throw new Error("Elegí al menos una sección.");
      lista = lista.map((a) => a.user_id === b.user_id ? { ...a, secciones: b.secciones } : a);
    } else if (b.accion === "clave") {
      if ((b.clave || "").length < 8) throw new Error("La contraseña debe tener al menos 8 caracteres.");
      lista = lista.map((a) => a.user_id === b.user_id ? { ...a, clave: b.clave } : a);
    } else if (b.accion === "eliminar") {
      if (b.user_id === local.get(K.ses)) throw new Error("No podés quitarte a vos mismo.");
      lista = lista.filter((a) => a.user_id !== b.user_id);
    }
    local.set(K.adm, lista);
    return { ok: true };
  },
  async config() { return { ultimo_ping: new Date().toISOString(), ...local.get(K.cfg, { nombre_eleccion: "Elecciones 2027 · Córdoba", carga_abierta: true, pin_carga: "" }) }; },
  async guardarConfig(c) { local.set(K.cfg, { ...(await demo.config()), ...c }); },
  async guardarAgrupacion(a) {
    const l = local.get(K.agr, AGR0);
    if (a.id) local.set(K.agr, l.map((x) => x.id === a.id ? { ...x, ...a, orden: +a.orden || 0 } : x));
    else local.set(K.agr, [...l, { ...a, id: Math.max(0, ...l.map((x) => x.id)) + 1, orden: +a.orden || 0, activa: true }]);
  },
  reiniciar() { Object.values(K).forEach((k) => local.del(k)); },
};

export const api = MODO_DEMO ? demo : supa;
