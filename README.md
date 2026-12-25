# Escrutinio Córdoba

App web para que los fiscales de mesa carguen el resultado de su mesa (con la foto del acta firmada) y los administradores sigan el escrutinio en vivo, cada uno con sus secciones.

- **Fiscales** (`/`): link único, sin usuario ni contraseña. Buscan su escuela entre las 5.448 de la provincia, ponen el número de mesa (solo números), copian los votos del acta y sacan la foto, que se comprime en el celular antes de subir (~300 KB).
- **Administradores** (`/admin.html`): usuario y contraseña. Resultados por agrupación, mapa de Córdoba por sección, mesas con alertas, foto de cada acta, verificación, historial de correcciones y descarga a Excel.
- **Administración general**: ve toda la provincia, crea administradores, les asigna secciones, configura agrupaciones, abre o cierra la carga y define un PIN opcional.

Tecnología: HTML, CSS y JavaScript sin compilación · Supabase (Postgres con seguridad por fila, Storage, Auth, Realtime, Edge Functions) · Cloudflare Pages · GitHub Actions para evitar la pausa del plan gratuito.

**Cómo instalarla:** seguí `GUIA_INSTALACION.md` (o el PDF con el mismo nombre).

**Modo demo:** con `public/assets/js/config.js` vacío la app funciona con datos de ejemplo. Usuarios: `general`, `capital`, `sierras`, `sur` · contraseña `demo2026`.

Listado de escuelas: Padrón Oficial de Establecimientos Educativos del Ministerio de Educación de la Nación (versión agosto 2023).
