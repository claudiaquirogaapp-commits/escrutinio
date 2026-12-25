// =====================================================================
//  CONFIGURACIÓN DE LA APP
//  Completá estos dos datos con los de tu proyecto de Supabase:
//  Supabase → Project Settings → API Keys (o "Data API")
//
//  Si los dejás vacíos, la app funciona en MODO DEMO (datos de ejemplo
//  guardados en el navegador), ideal para mostrarla antes de instalar.
// =====================================================================
export const CONFIG = {
  // Ej: "https://abcdefghijklmnop.supabase.co"
  SUPABASE_URL: "https://aegqvhpljhwbrfmmqsdv.supabase.co",

  // La clave pública: "Publishable key" (sb_publishable_...) o la "anon key".
  // ¡Nunca pongas acá la "secret key" ni la "service_role key"!
  SUPABASE_KEY: "sb_publishable_cA2aI2nTaF3GbYoUWOJITQ_J8QLuFxZ",

  // Los administradores entran con "usuario"; por dentro se guarda como
  // usuario@DOMINIO. Tiene que coincidir con el email del primer admin.
  DOMINIO_USUARIOS: "escrutinio.local",

  // Tamaño máximo de las fotos de las actas
  FOTO_LADO_MAXIMO: 1600,     // píxeles del lado más largo
  FOTO_PESO_OBJETIVO: 300,    // KB aproximados por foto
};
