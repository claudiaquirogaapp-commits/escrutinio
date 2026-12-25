# Guía de instalación · Escrutinio Córdoba

Esta guía explica, paso a paso y con los botones que hay que tocar, cómo poner la app en internet usando tres servicios gratuitos:

- **Supabase**: la base de datos, las fotos de las actas y el ingreso de administradores.
- **GitHub**: guarda los archivos de la app y hace la tarea automática que evita que Supabase se pause.
- **Cloudflare Pages**: publica la web con su dirección (por ejemplo `escrutinio-cordoba.pages.dev`).

Tiempo estimado: 45 minutos la primera vez. No hace falta instalar nada en la computadora: todo se hace desde el navegador.

---

## Contenido del paquete

| Carpeta / archivo | Para qué sirve |
|---|---|
| `public/` | La web completa (es lo que publica Cloudflare). |
| `public/index.html` | Página de los fiscales (link único, sin contraseña). |
| `public/admin.html` | Tablero de control de los administradores (con usuario y contraseña). |
| `public/assets/js/config.js` | **El único archivo que hay que editar**: la dirección y la clave de Supabase. |
| `public/data/escuelas.json` | Las 5.448 escuelas de Córdoba con su dirección (para el buscador). |
| `supabase/01_instalar.sql` | Crea las tablas, la seguridad, el lugar de las fotos y las funciones. |
| `supabase/02_escuelas_parte_1/2/3.sql` | Carga las escuelas en la base. |
| `supabase/03_primer_administrador.sql` | Convierte tu usuario en Administración general. |
| `supabase/functions/gestionar-admin/index.ts` | Función que permite crear administradores desde la app. |
| `.github/workflows/` | Las dos tareas automáticas que evitan que el proyecto se pause. |

> **Antes de instalar** podés mostrar la app en **modo demo**: si `config.js` está vacío, la app funciona con datos de ejemplo guardados en el navegador. Usuarios de prueba: `general`, `capital`, `sierras`, `sur`, contraseña `demo2026`.

---

## Paso 1 · Crear el proyecto en Supabase

1. Entrá a **supabase.com** → **Start your project** y creá una cuenta (podés usar tu cuenta de GitHub).
2. Tocá **New project**.
3. Completá:
    - **Name**: `escrutinio-cordoba`
    - **Database Password**: tocá **Generate a password** y guardala en un lugar seguro.
    - **Region**: **South America (São Paulo)**, es la más cercana a Córdoba.
4. Tocá **Create new project** y esperá 1 o 2 minutos a que termine.

## Paso 2 · Crear la base de datos

1. En el menú de la izquierda entrá a **SQL Editor**.
2. Tocá **New query** (o el **+**).
3. Abrí el archivo `supabase/01_instalar.sql` con el Bloc de notas, copiá **todo** el contenido y pegalo.
4. Tocá **Run** (abajo a la derecha). Tiene que decir **Success. No rows returned**.
5. Repetí lo mismo con cada uno de estos archivos, en orden, en una consulta nueva cada vez:
    - `02_escuelas_parte_1.sql`
    - `02_escuelas_parte_2.sql`
    - `02_escuelas_parte_3.sql`
6. Para comprobar, ejecutá esta consulta: `select count(*) from escuelas;` → tiene que dar **5448**.

> Si Supabase muestra un aviso de "consulta potencialmente destructiva", tocá **Run this query**: el archivo no borra datos.

## Paso 3 · Crear la Administración general

1. Menú izquierdo → **Authentication** → **Users** → **Add user** → **Create new user**.
2. Completá:
    - **Email**: `general@escrutinio.local`
    - **Password**: la contraseña con la que vas a entrar al tablero (mínimo 8 caracteres).
    - Marcá **Auto Confirm User**.
3. Tocá **Create user**.
4. Volvé a **SQL Editor** → **New query**, pegá el contenido de `03_primer_administrador.sql` y tocá **Run**. Abajo tiene que aparecer una fila con `general`.
5. **Seguridad importante**: andá a **Authentication** → **Sign In / Providers** (en algunas versiones **Providers** o **Settings**) y **desactivá "Allow new users to sign up"**. Así nadie puede crearse una cuenta por su cuenta. Dejá activado el proveedor **Email**.

En el tablero vas a ingresar con el usuario **`general`** (sin la parte `@escrutinio.local`) y esa contraseña.

## Paso 4 · Instalar la función para crear administradores

Esta función permite que la Administración general cree, edite y quite administradores desde la app, sin volver a entrar a Supabase.

1. Menú izquierdo → **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. En el nombre de la función escribí exactamente: `gestionar-admin`
3. Borrá el código de ejemplo, abrí `supabase/functions/gestionar-admin/index.ts`, copiá todo y pegalo.
4. Tocá **Deploy function**. Esperá a que diga que está activa.

No hay que cargar ninguna clave: Supabase ya le da a la función los permisos que necesita.

## Paso 5 · Conectar la web con Supabase

1. En Supabase, arriba tocá **Connect** (o andá a **Project Settings** → **Data API**) y copiá la **Project URL**. Es parecida a `https://abcdefghijk.supabase.co`.
2. Andá a **Project Settings** → **API Keys** y copiá la **Publishable key** (empieza con `sb_publishable_`). Si tu proyecto muestra las claves "Legacy", podés usar la **anon public**.
   > Nunca uses la **Secret key** ni la **service_role**: esas no se ponen en la web.
3. Abrí `public/assets/js/config.js` con el Bloc de notas y completá:

```js
SUPABASE_URL: "https://abcdefghijk.supabase.co",
SUPABASE_KEY: "sb_publishable_xxxxxxxxxxxxxxxx",
```

4. Guardá el archivo.

## Paso 6 · Subir la app a GitHub

1. Entrá a **github.com**, creá una cuenta si no tenés.
2. Arriba a la derecha **+** → **New repository**.
    - **Repository name**: `escrutinio-cordoba`
    - Elegí **Private** (recomendado).
    - Tocá **Create repository**.
3. En la página del repositorio vacío tocá **uploading an existing file**.
4. Arrastrá **todo el contenido** de la carpeta descomprimida (las carpetas `public`, `supabase`, `keepalive`, `.github` y los archivos sueltos). Esperá a que terminen de subir y tocá **Commit changes**.

> **Ojo con la carpeta `.github`**: en Mac y en algunas Windows las carpetas que empiezan con punto están ocultas. En Mac apretá **Cmd + Shift + .** en Finder para verlas; en Windows, en el Explorador → **Ver** → **Elementos ocultos**. Si no aparece en GitHub después de subir, creá las tareas a mano: **Add file** → **Create new file**, nombre `.github/workflows/mantener-supabase-activo.yml`, pegá el contenido del archivo y **Commit changes**; repetí con `mantener-repo-activo.yml`.

## Paso 7 · Activar la tarea que evita que Supabase se pause

En el plan gratuito, Supabase pausa el proyecto si pasa una semana sin uso. La tarea automática de GitHub "toca" la base cada 3 días para que eso no pase.

1. En tu repositorio de GitHub: **Settings** → **Secrets and variables** → **Actions** → **New repository secret**.
2. Creá estos dos secretos (nombre exacto y valor):
    - `SUPABASE_URL` → la Project URL del paso 5
    - `SUPABASE_KEY` → la Publishable key del paso 5
3. **Settings** → **Actions** → **General** → en **Workflow permissions** elegí **Read and write permissions** → **Save**. (Lo necesita la segunda tarea, que hace un cambio mínimo una vez por mes para que GitHub no apague las tareas por falta de movimiento.)
4. Probala: pestaña **Actions** → **Mantener Supabase activo** → **Run workflow** → **Run workflow**. En unos segundos tiene que aparecer un tilde verde ✅.
5. En el tablero de la app, **Configuración** → **Estado del sistema** → **Último aviso anti-pausa** muestra la fecha de la última vez que se ejecutó.

Si alguna vez el proyecto ya estaba pausado, entrá a Supabase y tocá **Restore project**; tarda unos minutos y no se pierden datos.

## Paso 8 · Publicar la web en Cloudflare Pages

1. Entrá a **dash.cloudflare.com** y creá una cuenta gratuita.
2. Menú izquierdo → **Workers & Pages** → **Create** (o **Create application**) → pestaña **Pages** → **Connect to Git** (o **Import an existing Git repository**).
3. Conectá tu cuenta de GitHub, autorizá el acceso al repositorio `escrutinio-cordoba` y elegilo.
4. En la configuración:
    - **Project name**: `escrutinio-cordoba` (define la dirección `escrutinio-cordoba.pages.dev`)
    - **Production branch**: `main`
    - **Framework preset**: **None**
    - **Build command**: dejar **vacío**
    - **Build output directory**: `public`
5. Tocá **Save and Deploy**. En menos de un minuto queda publicada.

Tus direcciones van a ser:

- Fiscales: `https://escrutinio-cordoba.pages.dev/`
- Administradores: `https://escrutinio-cordoba.pages.dev/admin.html`

Cada vez que cambies un archivo en GitHub, Cloudflare vuelve a publicar solo.

**Dominio propio (opcional):** en el proyecto de Cloudflare → **Custom domains** → **Set up a custom domain** y seguí los pasos.

## Paso 9 · Probar todo antes de la elección

1. Entrá a `/admin.html` con `general` y tu contraseña.
2. **Configuración** → **Agrupaciones**: cambiá las 4 de ejemplo por las reales (número de lista, nombre, color) y tocá **Guardar** en cada una. Con **+ Agregar** sumás más. Las que no uses, desmarcá **Activa**.
3. **Configuración** → poné el **nombre de la elección**.
4. **Administradores** → **+ Nuevo administrador** para cada coordinador: nombre, usuario, contraseña (con **generar** se crea una segura) y sus secciones. Pasale a cada uno su usuario y contraseña.
5. Abrí la página de fiscales desde el celular, cargá una **mesa de prueba** con una foto y fijate que aparezca en el tablero en vivo.
6. Borrá la prueba: tocá la mesa en el tablero → **Eliminar carga**.

## El día de la elección

- **Configuración** → **Carga abierta** activada. Si querés más seguridad, poné un **PIN de carga** (por ejemplo 4 números) y pasáselo a los fiscales junto con el link.
- Mandá el link de fiscales por WhatsApp. Pueden agregarlo a la pantalla de inicio del celular como si fuera una app.
- Los administradores siguen todo en `/admin.html`. Las mesas con diferencias aparecen en **Para revisar**; tocando cada una se ve la foto del acta para verificarla.
- Al terminar: desactivá **Carga abierta** y descargá todo con **Descargar Excel (CSV)**.

## Límites del plan gratuito de Supabase

| Recurso | Gratis | Cuánto usa la app |
|---|---|---|
| Base de datos | 500 MB | Menos de 10 MB, incluso con miles de mesas |
| Fotos (Storage) | 1 GB | Unos 300 KB por foto → entran unas **3.300 actas** |
| Transferencia | 5 GB por mes | Cada vez que un administrador abre una foto se usan unos 300 KB |
| Pausa por inactividad | 7 días | La evita la tarea automática del paso 7 |

**Si van a fiscalizar más de 3.000 mesas**, tenés dos opciones:

- En `config.js`, bajar `FOTO_PESO_OBJETIVO` a `200`: entran unas 5.000 actas y siguen siendo legibles.
- Pasar a **Supabase Pro** solo el mes de la elección (100 GB de fotos, sin pausas y con copias de seguridad diarias) y volver al plan gratuito después.

## Preguntas frecuentes

**Un fiscal se equivocó y ya envió.** Que vuelva a cargar la misma mesa: queda como **corrección**, la versión anterior se guarda en el historial y el administrador la ve marcada como "Corregida".

**La escuela no aparece en el buscador.** El fiscal toca **No encuentro mi escuela**, la carga a mano y elige la sección. En el tablero aparece en **Para revisar**.

**Se quedó sin señal en la mitad.** Lo que cargó queda guardado en el celular. Cuando vuelve la señal, abre el link y toca **Continuar la carga**.

**Olvidé la contraseña de la Administración general.** En Supabase → **Authentication** → **Users**, tocá el usuario `general@escrutinio.local` y usá la opción para cambiarle la contraseña (en el menú de tres puntos). Las contraseñas de los demás administradores se cambian desde la app, en **Administradores** → **Contraseña**.

**¿Los fiscales pueden ver los resultados?** No. Desde el link solo pueden cargar. La base de datos rechaza cualquier lectura que no venga de un administrador con sus secciones.

**¿Cómo cambio los colores o textos?** Los textos están en `public/index.html` y `public/admin.html`; los colores, al principio de `public/assets/css/app.css`.
