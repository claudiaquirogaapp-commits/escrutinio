// Capa de datos: habla con Supabase o, si no está configurado, usa el MODO DEMO
import { CONFIG } from "./config.js";
import { local } from "./ui.js";

export const MODO_DEMO = !CONFIG.SUPABASE_URL || !CONFIG.SUPABASE_KEY;
export const OTROS = [["blanco", "Votos en blanco"], ["nulos", "Votos nulos"], ["recurridos", "Votos recurridos"], ["impugnados", "Identidad impugnada"], ["comando", "Comando electoral"]];

// ---------- escuelas (archivo estático, rápido y sin consumir la base)
let _escuelas;
export function escuelas() {
  if (!_escuelas) _escuelas = fetch("data/escuelas.json").then((r) => { if (!r.ok) throw new Error("No se pudo cargar el listado de escuelas."); return r.json(); })
    .then((a) => a.map(([nombre, direccion, localidad, seccion, cue]) => ({ nombre, direccion, localidad, seccion, cue })));
  return _escuelas;
}
export const SECCIONES = ["Calamuchita", "Capital", "Colón", "Cruz del Eje", "General Roca", "General San Martín", "Ischilín", "Juárez Celman", "Marcos Juárez", "Minas", "Pocho", "Presidente Roque Sáenz Peña", "Punilla", "Río Cuarto", "Río Primero", "Río Seco", "Río Segundo", "San Alberto", "San Javier", "San Justo", "Santa María", "Sobremonte", "Tercero Arriba", "Totoral", "Tulumba", "Unión"];

// ¿la agrupación compite en esta categoría? (sin categorías marcadas = en todas)
export const compite = (a, cargoId) => !a.cargos || !a.cargos.length || a.cargos.map(Number).includes(Number(cargoId));

function mensaje(e) {
  const m = String(e?.message || e || "");
  if (/Failed to fetch|NetworkError|network|Load failed/i.test(m)) return "No hay conexión. Revisá la señal e intentá de nuevo: tus datos no se pierden.";
  if (/Invalid login credentials/i.test(m)) return "Usuario o contraseña incorrectos.";
  if (/JWT|session/i.test(m)) return "Tu sesión venció. Volvé a ingresar.";
  if (/exceeded the maximum allowed size|Payload too large/i.test(m)) return "La foto es demasiado pesada. Probá sacarla de nuevo.";
  if (/row-level security|permission denied/i.test(m)) return "No tenés permiso para hacer esto.";
  if (/function .* does not exist|Could not find the function/i.test(m)) return "Falta actualizar la base de datos: ejecutá el archivo 04_elecciones_y_categorias.sql en Supabase.";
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
const ordenar = (l) => l.sort((a, b) => (a.orden - b.orden) || (a.id - b.id));

const supa = {
  // ---- página del fiscal
  async configPublica() { const s = await sb(); const { data, error } = await s.rpc("config_publica"); if (error) fallar(error); return data; },
  async mesaCargada(eleccion, n) { const s = await sb(); const { data, error } = await s.rpc("mesa_cargada", { p_eleccion: eleccion, p_mesa: n }); if (error) return false; return !!data; },
  async subirFoto(blob, eleccion, mesa, ext) {
    const s = await sb();
    const path = `e${eleccion}/mesa-${mesa}/${crypto.randomUUID()}.${ext}`;
    const { error } = await s.storage.from("actas").upload(path, blob, { contentType: blob.type, upsert: false, cacheControl: "31536000" });
    if (error) fallar(error);
    return path;
  },
  async enviar(p) {
    const s = await sb();
    const { data, error } = await s.rpc("enviar_resultado", {
      p_eleccion: p.eleccion_id, p_mesa: p.mesa, p_escuela_cue: p.escuela_cue, p_escuela_manual: p.escuela_manual,
      p_fiscal_nombre: p.fiscal_nombre, p_fiscal_telefono: p.fiscal_telefono, p_electores: p.electores, p_votantes: p.votantes,
      p_sobres: p.sobres, p_cargos: p.cargos, p_foto_path: p.foto_path, p_observaciones: p.observaciones, p_pin: p.pin || null,
    });
    if (error) fallar(error);
    return data;
  },
  // ---- sesión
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
    return error ? null : data;
  },
  async salir() { const s = await sb(); await s.auth.signOut(); },
  // ---- elecciones, categorías y agrupaciones
  async elecciones() {
    const s = await sb();
    const [e, c, a] = await Promise.all([
      s.from("elecciones").select("*").order("fecha", { ascending: false, nullsFirst: false }).order("id", { ascending: false }),
      s.from("cargos").select("*"), s.from("agrupaciones").select("*")]);
    const err = e.error || c.error || a.error; if (err) fallar(err);
    return e.data.map((x) => ({ ...x, cargos: ordenar(c.data.filter((k) => k.eleccion_id === x.id)), agrupaciones: ordenar(a.data.filter((k) => k.eleccion_id === x.id)) }));
  },
  async guardarEleccion(x) {
    const s = await sb();
    const fila = { nombre: x.nombre, fecha: x.fecha || null, carga_abierta: !!x.carga_abierta, pin_carga: x.pin_carga || null, archivada: !!x.archivada };
    if (x.id) { const { error } = await s.from("elecciones").update(fila).eq("id", x.id); if (error) fallar(error); return x.id; }
    const { data, error } = await s.from("elecciones").insert(fila).select("id").single(); if (error) fallar(error);
    const { error: e2 } = await s.from("cargos").insert({ eleccion_id: data.id, nombre: "Categoría única", orden: 1 }); if (e2) fallar(e2);
    return data.id;
  },
  async borrarEleccion(id) {
    const s = await sb(); const { data, error } = await s.from("elecciones").delete().eq("id", id).select("id");
    if (error) fallar(error); if (!data.length) throw new Error("No se puede borrar: la elección ya tiene mesas cargadas. Podés archivarla.");
  },
  async guardarCargo(c) {
    const s = await sb(); const fila = { nombre: c.nombre, orden: +c.orden || 0 };
    const { error } = c.id ? await s.from("cargos").update(fila).eq("id", c.id) : await s.from("cargos").insert({ ...fila, eleccion_id: c.eleccion_id });
    if (error) fallar(error);
  },
  async borrarCargo(id) {
    const s = await sb(); const { data, error } = await s.from("cargos").delete().eq("id", id).select("id");
    if (error) fallar(error); if (!data.length) throw new Error("No se puede borrar: la elección ya tiene mesas cargadas.");
  },
  async guardarAgrupacion(a) {
    const s = await sb();
    const fila = { numero: a.numero || null, nombre: a.nombre, color: a.color, orden: +a.orden || 0, activa: a.activa !== false, cargos: a.cargos?.length ? a.cargos : null };
    const { error } = a.id ? await s.from("agrupaciones").update(fila).eq("id", a.id) : await s.from("agrupaciones").insert({ ...fila, eleccion_id: a.eleccion_id });
    if (error) fallar(error);
  },
  // ---- resultados
  async resultados(eleccion) {
    const s = await sb(); let todo = [];
    for (let i = 0; ; i += 1000) {
      const { data, error } = await s.from("resultados").select("*").eq("eleccion_id", eleccion).order("mesa").range(i, i + 999);
      if (error) fallar(error);
      todo = todo.concat(data);
      if (data.length < 1000) break;
    }
    return todo;
  },
  async urlFoto(path) { const s = await sb(); const { data, error } = await s.storage.from("actas").createSignedUrl(path, 3600); if (error) fallar(error); return data.signedUrl; },
  async historial(eleccion, mesa) { const s = await sb(); const { data, error } = await s.from("resultados_historial").select("*").eq("eleccion_id", eleccion).eq("mesa", mesa).order("reemplazado_en", { ascending: false }); if (error) fallar(error); return data; },
  async verificar(eleccion, mesa, verificada, nota) { const s = await sb(); const { error } = await s.rpc("verificar_mesa", { p_eleccion: eleccion, p_mesa: mesa, p_verificada: verificada, p_nota: nota }); if (error) fallar(error); },
  async borrarMesa(eleccion, mesa) { const s = await sb(); const { error } = await s.from("resultados").delete().eq("eleccion_id", eleccion).eq("mesa", mesa); if (error) fallar(error); },
  suscribir(cb) {
    let canal, cerrado = false;
    sb().then((s) => {
      if (cerrado) return;
      canal = s.channel("resultados-en-vivo").on("postgres_changes", { event: "*", schema: "public", table: "resultados" }, (p) => cb(p)).subscribe();
    });
    return () => { cerrado = true; if (canal) _sb.removeChannel(canal); };
  },
  // ---- administradores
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
      if (/Failed to send|not found|404/i.test(m)) m = "Falta instalar la función gestionar-admin en Supabase (ver la guía, paso 4).";
      throw new Error(m);
    }
    if (data?.error) throw new Error(data.error);
    return data;
  },
  async estado() { const s = await sb(); const { data, error } = await s.from("config").select("ultimo_ping").eq("id", 1).single(); if (error) fallar(error); return data; },
};

// =====================================================================
//  MODO DEMO (sin Supabase): todo queda guardado en este navegador
// =====================================================================
const K = { res: "demo2_resultados", hist: "demo2_historial", adm: "demo2_admins", ele: "demo2_elecciones", car: "demo2_cargos", agr: "demo2_agrupaciones", ses: "demo2_sesion" };
const fotosDemo = new Map();
const ELE0 = [
  { id: 1, nombre: "Generales 2027", fecha: "2027-10-24", carga_abierta: true, pin_carga: "", archivada: false },
  { id: 2, nombre: "PASO 2027", fecha: "2027-08-08", carga_abierta: false, pin_carga: "", archivada: false },
];
const CAR0 = [
  { id: 1, eleccion_id: 1, nombre: "Diputados nacionales", orden: 1 },
  { id: 2, eleccion_id: 1, nombre: "Senadores nacionales", orden: 2 },
  { id: 3, eleccion_id: 2, nombre: "Diputados nacionales", orden: 1 },
];
const AGR0 = [
  { id: 1, eleccion_id: 1, numero: "Lista 101", nombre: "Agrupación A", color: "#0d2f48", orden: 1, activa: true, cargos: null },
  { id: 2, eleccion_id: 1, numero: "Lista 202", nombre: "Agrupación B", color: "#3785b6", orden: 2, activa: true, cargos: null },
  { id: 3, eleccion_id: 1, numero: "Lista 303", nombre: "Agrupación C", color: "#c8102e", orden: 3, activa: true, cargos: null },
  { id: 4, eleccion_id: 1, numero: "Lista 404", nombre: "Agrupación D", color: "#e8a317", orden: 4, activa: true, cargos: [1] },
  { id: 5, eleccion_id: 2, numero: "Lista 101", nombre: "Agrupación A", color: "#0d2f48", orden: 1, activa: true, cargos: null },
  { id: 6, eleccion_id: 2, numero: "Lista 202", nombre: "Agrupación B", color: "#3785b6", orden: 2, activa: true, cargos: null },
  { id: 7, eleccion_id: 2, numero: "Lista 303", nombre: "Agrupación C", color: "#c8102e", orden: 3, activa: true, cargos: null },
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
const lista = (k, d) => local.get(k, d);
const nuevoId = (l) => Math.max(0, ...l.map((x) => x.id)) + 1;

function votosCargo(sobres, agr) {
  const votos = {}; let resto = sobres;
  const rep = [0.34 + azar() * 0.06, 0.27 + azar() * 0.07, 0.14 + azar() * 0.05, 0.09 + azar() * 0.03];
  agr.forEach((a, i) => { const v = Math.floor(sobres * (rep[i] ?? 0.05)); votos[a.id] = v; resto -= v; });
  const nulos = Math.floor(resto * 0.25), recurridos = azar() < 0.2 ? 1 : 0, blanco = resto - nulos - recurridos + (azar() < 0.06 ? 3 : 0);
  return { votos, blanco, nulos, recurridos, impugnados: 0, comando: 0, total: Object.values(votos).reduce((a, b) => a + b, 0) + blanco + nulos + recurridos };
}
function filaFalsa(eleccionId, e, mesa, t) {
  const electores = 320 + Math.floor(azar() * 40), votantes = Math.floor(electores * (0.66 + azar() * 0.12));
  const sobres = votantes + (azar() < 0.1 ? Math.floor(azar() * 5) - 1 : 0);
  const cargos = {};
  lista(K.car, CAR0).filter((c) => c.eleccion_id === eleccionId).forEach((c) => {
    cargos[c.id] = votosCargo(sobres, lista(K.agr, AGR0).filter((a) => a.eleccion_id === eleccionId && a.activa && compite(a, c.id)));
  });
  const ts = new Date(t || Date.now() - Math.floor(azar() * 5400000)).toISOString();
  return { eleccion_id: eleccionId, mesa, escuela_cue: e.cue, escuela_nombre: e.nombre, escuela_direccion: e.direccion, escuela_localidad: e.localidad, seccion: e.seccion, escuela_manual: false,
    fiscal_nombre: NOMBRES[Math.floor(azar() * NOMBRES.length)], fiscal_telefono: "", electores, votantes, sobres, cargos,
    foto_path: `demo:${eleccionId}:${mesa}`, observaciones: null, comprobante: "M" + mesa + "-" + Math.floor(azar() * 1e5).toString(36).toUpperCase(), verificada: azar() < 0.3, verificada_por: null, verificada_en: null,
    nota_admin: null, correcciones: 0, creado_en: ts, actualizado_en: ts };
}
async function datosDemo() {
  let r = local.get(K.res);
  if (!r) {
    const esc = await escuelas(); r = [];
    for (const [eleccionId, plan] of [[1, { Capital: 16, Colón: 5, Punilla: 5, "Santa María": 3, "Río Cuarto": 5, "San Justo": 4, "General San Martín": 3, "Juárez Celman": 2, "Río Segundo": 3, "Tercero Arriba": 2, Unión: 2, "Marcos Juárez": 2, "Cruz del Eje": 1 }],
      [2, { Capital: 22, Colón: 7, Punilla: 6, "Santa María": 4, "Río Cuarto": 7, "San Justo": 5, "General San Martín": 4, "Río Segundo": 4, "Tercero Arriba": 3, Unión: 3, "Marcos Juárez": 3, Calamuchita: 3 }]]) {
      const usadas = new Set();
      for (const [sec, n] of Object.entries(plan)) {
        const pool = esc.filter((e) => e.seccion === sec);
        for (let i = 0; i < n; i++) {
          const e = pool[Math.floor(azar() * pool.length)];
          const base = sec === "Capital" ? 100 + Math.floor(azar() * 2900) : 3000 + Math.floor(azar() * 5800);
          const k = 1 + Math.floor(azar() * 3);
          for (let j = 0; j < k; j++) { const m = base + j; if (!usadas.has(m)) { usadas.add(m); r.push(filaFalsa(eleccionId, e, m)); } }
        }
      }
    }
    local.set(K.res, r);
  }
  return r;
}
function actaDemo(f) {
  const c = document.createElement("canvas"); c.width = 900; c.height = 1200;
  const x = c.getContext("2d");
  x.fillStyle = "#f7f4ec"; x.fillRect(0, 0, 900, 1200);
  x.fillStyle = "#222"; x.font = "bold 34px sans-serif"; x.fillText("ACTA DE ESCRUTINIO", 60, 80);
  x.font = "22px sans-serif"; x.fillText(`${(f.escuela_nombre || "").slice(0, 44)} · Mesa ${f.mesa}`, 60, 122);
  const agr = lista(K.agr, AGR0), car = lista(K.car, CAR0).filter((k) => f.cargos[k.id]);
  x.font = "21px sans-serif"; x.fillText(`Electores ${f.electores} · Votantes ${f.votantes} · Sobres ${f.sobres}`, 60, 165);
  const col0 = 520, ancho = Math.min(170, 330 / Math.max(1, car.length));
  car.forEach((k, i) => { x.font = "bold 17px sans-serif"; x.fillText(k.nombre.split(" ")[0].toUpperCase(), col0 + i * ancho, 215); });
  const filas = [...agr.filter((a) => a.eleccion_id === f.eleccion_id).map((a) => [`${a.numero || ""} ${a.nombre}`, (cv) => cv.votos[a.id]]),
    ["En blanco", (cv) => cv.blanco], ["Nulos", (cv) => cv.nulos], ["Recurridos", (cv) => cv.recurridos], ["TOTAL", (cv) => cv.total]];
  let y = 235; x.strokeStyle = "#999";
  filas.forEach(([t, fn]) => {
    x.strokeRect(60, y, 790, 62); x.font = "23px sans-serif"; x.fillStyle = "#222"; x.fillText(t, 78, y + 40);
    car.forEach((k, i) => { const v = fn(f.cargos[k.id]); x.font = "bold 28px 'Comic Sans MS',cursive"; x.fillStyle = "#1b3a8a"; x.fillText(v == null ? "—" : String(v), col0 + i * ancho, y + 42); });
    y += 62;
  });
  x.fillStyle = "#222"; x.font = "20px sans-serif"; x.fillText("Firma presidente de mesa", 80, 1150); x.fillText("Firma fiscales", 560, 1150);
  x.strokeStyle = "#1b3a8a"; x.lineWidth = 3; x.beginPath(); x.moveTo(90, 1110); x.bezierCurveTo(150, 1060, 200, 1130, 280, 1085); x.moveTo(570, 1105); x.bezierCurveTo(620, 1070, 690, 1125, 760, 1080); x.stroke();
  return c.toDataURL("image/jpeg", 0.72);
}
const demoElecciones = () => lista(K.ele, ELE0).map((x) => ({ ...x, cargos: ordenar(lista(K.car, CAR0).filter((k) => k.eleccion_id === x.id)), agrupaciones: ordenar(lista(K.agr, AGR0).filter((k) => k.eleccion_id === x.id)) }))
  .sort((a, b) => String(b.fecha || "").localeCompare(String(a.fecha || "")) || b.id - a.id);

const demo = {
  async configPublica() {
    await espera(150);
    return { nombre_eleccion: "Fiscalización Córdoba", elecciones: demoElecciones().filter((e) => e.carga_abierta && !e.archivada)
      .map((e) => ({ id: e.id, nombre: e.nombre, fecha: e.fecha, requiere_pin: !!e.pin_carga, cargos: e.cargos, agrupaciones: e.agrupaciones.filter((a) => a.activa) })) };
  },
  async mesaCargada(eleccion, n) { return (await datosDemo()).some((r) => r.eleccion_id === eleccion && r.mesa === n); },
  async subirFoto(blob, eleccion, mesa, ext) {
    await espera(500);
    const path = `e${eleccion}/mesa-${mesa}/${crypto.randomUUID?.() || Date.now()}.${ext}`;
    fotosDemo.set(path, URL.createObjectURL(blob));
    try { const fr = new FileReader(); fr.onload = () => { try { sessionStorage.setItem("foto:" + path, fr.result); } catch { /* sin espacio */ } }; fr.readAsDataURL(blob); } catch { /* nada */ }
    return path;
  },
  async enviar(p) {
    await espera(500);
    const el = demoElecciones().find((e) => e.id === p.eleccion_id);
    if (!el || el.archivada) throw new Error("La elección elegida no existe. Recargá la página.");
    if (!el.carga_abierta) throw new Error(`La carga de "${el.nombre}" está cerrada por la administración.`);
    if (el.pin_carga && p.pin !== el.pin_carga) throw new Error("El PIN de carga no es correcto.");
    const cargos = {};
    for (const c of el.cargos) {
      const cv = p.cargos[c.id]; if (!cv) throw new Error(`Faltan los votos de la categoría ${c.nombre}.`);
      const t = Object.values(cv.votos).reduce((a, b) => a + b, 0) + OTROS.reduce((s, [k]) => s + (cv[k] || 0), 0);
      cargos[c.id] = { ...cv, total: t };
    }
    const r = await datosDemo(), hist = lista(K.hist, []);
    const prev = r.find((x) => x.eleccion_id === p.eleccion_id && x.mesa === p.mesa);
    let e;
    if (p.escuela_cue) { e = (await escuelas()).find((x) => x.cue === p.escuela_cue); if (!e) throw new Error("No se encontró la escuela elegida."); }
    else e = { cue: null, nombre: p.escuela_manual.nombre, direccion: p.escuela_manual.direccion, localidad: p.escuela_manual.localidad, seccion: p.escuela_manual.seccion };
    const comprobante = "M" + p.mesa + "-" + Math.random().toString(36).slice(2, 7).toUpperCase();
    const ahora = new Date().toISOString();
    const fila = { eleccion_id: p.eleccion_id, mesa: p.mesa, escuela_cue: e.cue, escuela_nombre: e.nombre, escuela_direccion: e.direccion, escuela_localidad: e.localidad, seccion: e.seccion, escuela_manual: !p.escuela_cue,
      fiscal_nombre: p.fiscal_nombre, fiscal_telefono: p.fiscal_telefono, electores: p.electores, votantes: p.votantes, sobres: p.sobres, cargos, foto_path: p.foto_path, observaciones: p.observaciones,
      comprobante, verificada: false, verificada_por: null, verificada_en: null, nota_admin: null, correcciones: prev ? prev.correcciones + 1 : 0, creado_en: prev ? prev.creado_en : ahora, actualizado_en: ahora };
    if (prev) { hist.unshift({ id: Date.now(), eleccion_id: p.eleccion_id, mesa: p.mesa, seccion: prev.seccion, datos: prev, reemplazado_en: ahora }); local.set(K.hist, hist); }
    local.set(K.res, [...r.filter((x) => x !== prev), fila]);
    return { comprobante, correccion: !!prev };
  },
  async login(usuario, clave) {
    await espera(300);
    const a = lista(K.adm, ADM0).find((x) => x.usuario === usuario.trim().toLowerCase().split("@")[0] && x.clave === clave);
    if (!a) throw new Error("Usuario o contraseña incorrectos.");
    local.set(K.ses, a.user_id);
    return demo._perfil(a);
  },
  _perfil(a) { return { user_id: a.user_id, usuario: a.usuario, nombre: a.nombre, es_general: a.es_general, secciones: a.es_general ? SECCIONES : a.secciones }; },
  async perfil() { const id = local.get(K.ses); const a = id && lista(K.adm, ADM0).find((x) => x.user_id === id); return a ? demo._perfil(a) : null; },
  async salir() { local.del(K.ses); },
  async elecciones() { await datosDemo(); return demoElecciones(); },
  async guardarEleccion(x) {
    const l = lista(K.ele, ELE0);
    if (x.id) { local.set(K.ele, l.map((e) => e.id === x.id ? { ...e, ...x } : e)); return x.id; }
    const id = nuevoId(l); local.set(K.ele, [...l, { id, nombre: x.nombre, fecha: x.fecha || null, carga_abierta: !!x.carga_abierta, pin_carga: x.pin_carga || "", archivada: false }]);
    const c = lista(K.car, CAR0); local.set(K.car, [...c, { id: nuevoId(c), eleccion_id: id, nombre: "Categoría única", orden: 1 }]);
    return id;
  },
  async borrarEleccion(id) {
    if ((await datosDemo()).some((r) => r.eleccion_id === id)) throw new Error("No se puede borrar: la elección ya tiene mesas cargadas. Podés archivarla.");
    local.set(K.ele, lista(K.ele, ELE0).filter((e) => e.id !== id));
  },
  async guardarCargo(c) {
    const l = lista(K.car, CAR0);
    if (c.id) local.set(K.car, l.map((x) => x.id === c.id ? { ...x, nombre: c.nombre, orden: +c.orden || 0 } : x));
    else local.set(K.car, [...l, { id: nuevoId(l), eleccion_id: c.eleccion_id, nombre: c.nombre, orden: +c.orden || 0 }]);
  },
  async borrarCargo(id) {
    const c = lista(K.car, CAR0).find((x) => x.id === id);
    if ((await datosDemo()).some((r) => r.eleccion_id === c?.eleccion_id)) throw new Error("No se puede borrar: la elección ya tiene mesas cargadas.");
    local.set(K.car, lista(K.car, CAR0).filter((x) => x.id !== id));
  },
  async guardarAgrupacion(a) {
    const l = lista(K.agr, AGR0), fila = { numero: a.numero || null, nombre: a.nombre, color: a.color, orden: +a.orden || 0, activa: a.activa !== false, cargos: a.cargos?.length ? a.cargos : null };
    if (a.id) local.set(K.agr, l.map((x) => x.id === a.id ? { ...x, ...fila } : x));
    else local.set(K.agr, [...l, { ...fila, id: nuevoId(l), eleccion_id: a.eleccion_id }]);
  },
  async resultados(eleccion) {
    await espera(200); const p = await demo.perfil();
    return (await datosDemo()).filter((r) => r.eleccion_id === eleccion && (p.es_general || p.secciones.includes(r.seccion))).sort((a, b) => a.mesa - b.mesa);
  },
  async urlFoto(path) {
    if (fotosDemo.has(path)) return fotosDemo.get(path);
    try { const s = sessionStorage.getItem("foto:" + path); if (s) return s; } catch { /* nada */ }
    const f = (await datosDemo()).find((r) => r.foto_path === path) || (lista(K.hist, []).find((h) => h.datos.foto_path === path) || {}).datos;
    const url = actaDemo(f); fotosDemo.set(path, url); return url;
  },
  async historial(eleccion, mesa) { return lista(K.hist, []).filter((h) => h.eleccion_id === eleccion && h.mesa === mesa); },
  async verificar(eleccion, mesa, verificada, nota) {
    const p = await demo.perfil(), r = await datosDemo();
    local.set(K.res, r.map((x) => x.eleccion_id === eleccion && x.mesa === mesa ? { ...x, verificada, verificada_por: verificada ? p.usuario : null, verificada_en: verificada ? new Date().toISOString() : null, nota_admin: nota || null } : x));
  },
  async borrarMesa(eleccion, mesa) { local.set(K.res, (await datosDemo()).filter((x) => !(x.eleccion_id === eleccion && x.mesa === mesa))); },
  suscribir(cb) {
    const alCambiar = (e) => { if (e.key === K.res) cb({ eventType: "UPDATE" }); };
    addEventListener("storage", alCambiar);
    const t = setInterval(async () => {
      const p = await demo.perfil(); if (!p) return;
      const abierta = demoElecciones().find((e) => e.carga_abierta && !e.archivada); if (!abierta) return;
      const esc = (await escuelas()).filter((e) => p.secciones.includes(e.seccion));
      const r = await datosDemo(); let m;
      do { m = 100 + Math.floor(Math.random() * 8800); } while (r.some((x) => x.eleccion_id === abierta.id && x.mesa === m));
      semilla = Math.floor(Math.random() * 233280);
      const fila = filaFalsa(abierta.id, esc[Math.floor(Math.random() * esc.length)], m, Date.now()); fila.verificada = false;
      local.set(K.res, [...r, fila]);
      cb({ eventType: "INSERT", new: fila });
    }, 30000);
    return () => { clearInterval(t); removeEventListener("storage", alCambiar); };
  },
  async admins() { return lista(K.adm, ADM0).map(({ clave, ...a }) => a); },
  async gestionarAdmin(b) {
    await espera(300);
    let l = lista(K.adm, ADM0);
    if (b.accion === "crear") {
      const usuario = String(b.usuario || "").trim().toLowerCase();
      if (!/^[a-z0-9._-]{3,30}$/.test(usuario)) throw new Error("El usuario debe tener entre 3 y 30 letras, números, puntos o guiones, sin espacios.");
      if ((b.nombre || "").trim().length < 3) throw new Error("Poné un nombre de al menos 3 letras.");
      if ((b.clave || "").length < 8) throw new Error("La contraseña debe tener al menos 8 caracteres.");
      if (!b.es_general && !(b.secciones || []).length) throw new Error("Elegí al menos una sección.");
      if (l.some((a) => a.usuario === usuario)) throw new Error("Ese usuario ya existe.");
      l.push({ user_id: "u-" + Date.now(), usuario, clave: b.clave, nombre: b.nombre.trim(), es_general: !!b.es_general, secciones: b.es_general ? ["*"] : b.secciones });
    } else if (b.accion === "secciones") {
      if (!(b.secciones || []).length) throw new Error("Elegí al menos una sección.");
      l = l.map((a) => a.user_id === b.user_id ? { ...a, secciones: b.secciones } : a);
    } else if (b.accion === "clave") {
      if ((b.clave || "").length < 8) throw new Error("La contraseña debe tener al menos 8 caracteres.");
      l = l.map((a) => a.user_id === b.user_id ? { ...a, clave: b.clave } : a);
    } else if (b.accion === "eliminar") {
      if (b.user_id === local.get(K.ses)) throw new Error("No podés quitarte a vos mismo.");
      l = l.filter((a) => a.user_id !== b.user_id);
    }
    local.set(K.adm, l);
    return { ok: true };
  },
  async estado() { return { ultimo_ping: new Date().toISOString() }; },
  reiniciar() { Object.values(K).forEach((k) => local.del(k)); },
};

export const api = MODO_DEMO ? demo : supa;
