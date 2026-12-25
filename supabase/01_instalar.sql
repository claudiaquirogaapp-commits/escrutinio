-- =====================================================================
--  ESCRUTINIO DE MESAS · CÓRDOBA
--  Archivo 1 de 3: estructura, seguridad, fotos y funciones
--  Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run
--  Se puede volver a ejecutar sin romper nada (es "idempotente").
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. TABLAS
-- ---------------------------------------------------------------------

-- Configuración general (una sola fila)
create table if not exists public.config (
  id               int primary key default 1 check (id = 1),
  nombre_eleccion  text not null default 'Elecciones 2027 · Córdoba',
  carga_abierta    boolean not null default true,
  pin_carga        text,                       -- vacío = los fiscales no necesitan PIN
  ultimo_ping      timestamptz                 -- lo actualiza la acción que evita la pausa
);
insert into public.config (id) values (1) on conflict (id) do nothing;

-- Secciones (los 26 departamentos de Córdoba)
create table if not exists public.secciones (
  nombre text primary key
);
insert into public.secciones (nombre) values
  ('Calamuchita'),('Capital'),('Colón'),('Cruz del Eje'),('General Roca'),('General San Martín'),
  ('Ischilín'),('Juárez Celman'),('Marcos Juárez'),('Minas'),('Pocho'),('Presidente Roque Sáenz Peña'),
  ('Punilla'),('Río Cuarto'),('Río Primero'),('Río Seco'),('Río Segundo'),('San Alberto'),
  ('San Javier'),('San Justo'),('Santa María'),('Sobremonte'),('Tercero Arriba'),('Totoral'),
  ('Tulumba'),('Unión')
on conflict (nombre) do nothing;

-- Escuelas (se cargan con los archivos 02_escuelas_parte_*.sql)
create table if not exists public.escuelas (
  cue        text primary key,
  nombre     text not null,
  direccion  text,
  localidad  text,
  seccion    text not null references public.secciones(nombre)
);
create index if not exists escuelas_seccion_idx on public.escuelas (seccion);

-- Agrupaciones / listas que compiten
create table if not exists public.agrupaciones (
  id       serial primary key,
  numero   text,                                -- ej: "Lista 101"
  nombre   text not null,                       -- ej: "Agrupación A"
  color    text not null default '#3785b6' check (color ~ '^#[0-9a-fA-F]{6}$'),
  orden    int  not null default 0,
  activa   boolean not null default true
);
insert into public.agrupaciones (numero, nombre, color, orden)
select * from (values
  ('Lista 101','Agrupación A','#0d2f48',1),
  ('Lista 202','Agrupación B','#3785b6',2),
  ('Lista 303','Agrupación C','#c8102e',3),
  ('Lista 404','Agrupación D','#e8a317',4)
) v(numero,nombre,color,orden)
where not exists (select 1 from public.agrupaciones);

-- Resultados: una fila por mesa
create table if not exists public.resultados (
  mesa               int primary key check (mesa between 1 and 99999),
  escuela_cue        text references public.escuelas(cue),
  escuela_nombre     text not null,
  escuela_direccion  text,
  escuela_localidad  text,
  seccion            text not null references public.secciones(nombre),
  escuela_manual     boolean not null default false,
  fiscal_nombre      text not null,
  fiscal_telefono    text,
  electores          int not null check (electores >= 0),
  votantes           int not null check (votantes >= 0),
  sobres             int not null check (sobres >= 0),
  votos              jsonb not null default '{}'::jsonb,   -- {"id_agrupacion": votos}
  blanco             int not null default 0 check (blanco >= 0),
  nulos              int not null default 0 check (nulos >= 0),
  recurridos         int not null default 0 check (recurridos >= 0),
  impugnados         int not null default 0 check (impugnados >= 0),
  comando            int not null default 0 check (comando >= 0),
  total              int not null default 0,
  foto_path          text,
  observaciones      text,
  comprobante        text not null,
  verificada         boolean not null default false,
  verificada_por     text,
  verificada_en      timestamptz,
  nota_admin         text,
  correcciones       int not null default 0,
  creado_en          timestamptz not null default now(),
  actualizado_en     timestamptz not null default now()
);
create index if not exists resultados_seccion_idx on public.resultados (seccion);

-- Historial: guarda la versión anterior cada vez que una mesa se corrige
create table if not exists public.resultados_historial (
  id              bigserial primary key,
  mesa            int not null,
  seccion         text,
  datos           jsonb not null,
  reemplazado_en  timestamptz not null default now()
);
create index if not exists historial_mesa_idx on public.resultados_historial (mesa);

-- Administradores (cada uno es un usuario de Supabase Auth)
create table if not exists public.admins (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  usuario     text unique not null,
  nombre      text not null,
  es_general  boolean not null default false,
  creado_en   timestamptz not null default now()
);
create table if not exists public.admin_secciones (
  user_id  uuid not null references public.admins(user_id) on delete cascade,
  seccion  text not null references public.secciones(nombre) on delete cascade,
  primary key (user_id, seccion)
);

-- ---------------------------------------------------------------------
-- 2. FUNCIONES DE PERMISOS
-- ---------------------------------------------------------------------
create or replace function public.es_admin_general()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid() and es_general);
$$;

create or replace function public.puede_ver(p_seccion text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.admins a
    where a.user_id = auth.uid()
      and (a.es_general or exists (
        select 1 from public.admin_secciones s
        where s.user_id = a.user_id and s.seccion = p_seccion))
  );
$$;

-- ---------------------------------------------------------------------
-- 3. SEGURIDAD POR FILA (RLS)
--    Los fiscales (rol "anon") no leen ni escriben tablas directamente:
--    solo pueden usar las funciones enviar_resultado, config_publica,
--    mesa_cargada y ping. Los administradores ven solo sus secciones.
-- ---------------------------------------------------------------------
alter table public.config               enable row level security;
alter table public.secciones            enable row level security;
alter table public.escuelas             enable row level security;
alter table public.agrupaciones         enable row level security;
alter table public.resultados           enable row level security;
alter table public.resultados_historial enable row level security;
alter table public.admins               enable row level security;
alter table public.admin_secciones      enable row level security;

drop policy if exists config_leer       on public.config;
drop policy if exists config_editar     on public.config;
create policy config_leer   on public.config for select to authenticated using (exists (select 1 from public.admins where user_id = auth.uid()));
create policy config_editar on public.config for update to authenticated using (public.es_admin_general()) with check (public.es_admin_general());

drop policy if exists secciones_leer on public.secciones;
create policy secciones_leer on public.secciones for select to anon, authenticated using (true);

drop policy if exists escuelas_leer on public.escuelas;
create policy escuelas_leer on public.escuelas for select to anon, authenticated using (true);

drop policy if exists agrup_leer    on public.agrupaciones;
drop policy if exists agrup_insert  on public.agrupaciones;
drop policy if exists agrup_update  on public.agrupaciones;
create policy agrup_leer   on public.agrupaciones for select to anon, authenticated using (activa or public.es_admin_general());
create policy agrup_insert on public.agrupaciones for insert to authenticated with check (public.es_admin_general());
create policy agrup_update on public.agrupaciones for update to authenticated using (public.es_admin_general()) with check (public.es_admin_general());

drop policy if exists res_leer    on public.resultados;
drop policy if exists res_borrar  on public.resultados;
create policy res_leer   on public.resultados for select to authenticated using (public.puede_ver(seccion));
create policy res_borrar on public.resultados for delete to authenticated using (public.es_admin_general());

drop policy if exists hist_leer on public.resultados_historial;
create policy hist_leer on public.resultados_historial for select to authenticated using (public.puede_ver(seccion));

drop policy if exists admins_leer on public.admins;
create policy admins_leer on public.admins for select to authenticated using (user_id = auth.uid() or public.es_admin_general());

drop policy if exists adsec_leer on public.admin_secciones;
create policy adsec_leer on public.admin_secciones for select to authenticated using (user_id = auth.uid() or public.es_admin_general());

-- Permisos de tabla (RLS decide qué filas)
revoke all on public.config, public.resultados, public.resultados_historial, public.admins, public.admin_secciones from anon;
grant select on public.secciones, public.escuelas, public.agrupaciones to anon, authenticated;
grant select, update on public.config to authenticated;
grant select, delete on public.resultados to authenticated;
grant select on public.resultados_historial, public.admins, public.admin_secciones to authenticated;
grant select, insert, update on public.agrupaciones to authenticated;
grant usage, select on sequence public.agrupaciones_id_seq to authenticated;

-- ---------------------------------------------------------------------
-- 4. FOTOS DE LAS ACTAS (Storage)
--    Bucket privado. Los fiscales solo pueden SUBIR (no ver ni borrar).
--    Cada administrador ve las fotos de sus secciones.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('actas', 'actas', false, 3145728, array['image/webp','image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 3145728, allowed_mime_types = array['image/webp','image/jpeg'];

drop policy if exists actas_subir on storage.objects;
drop policy if exists actas_ver   on storage.objects;
create policy actas_subir on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'actas' and name ~ '^mesa-[0-9]{1,5}/[0-9a-f-]{36}\.(webp|jpg)$');
create policy actas_ver on storage.objects for select to authenticated
  using (bucket_id = 'actas' and (
    public.es_admin_general() or exists (
      select 1 from public.resultados r where r.foto_path = storage.objects.name and public.puede_ver(r.seccion))
    or exists (
      select 1 from public.resultados_historial h where h.datos->>'foto_path' = storage.objects.name and public.puede_ver(h.seccion))
  ));

-- ---------------------------------------------------------------------
-- 5. FUNCIONES PÚBLICAS (las usa la página del fiscal)
-- ---------------------------------------------------------------------

-- Datos mínimos para la pantalla del fiscal (nunca devuelve el PIN)
create or replace function public.config_publica()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'nombre_eleccion', nombre_eleccion,
    'carga_abierta',   carga_abierta,
    'requiere_pin',    coalesce(pin_carga, '') <> '')
  from public.config where id = 1;
$$;

-- ¿La mesa ya fue cargada? (solo sí/no, sin revelar resultados)
create or replace function public.mesa_cargada(p_mesa int)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.resultados where mesa = p_mesa);
$$;

-- Carga del resultado de una mesa
create or replace function public.enviar_resultado(
  p_mesa            int,
  p_escuela_cue     text,
  p_escuela_manual  jsonb,
  p_fiscal_nombre   text,
  p_fiscal_telefono text,
  p_electores       int,
  p_votantes        int,
  p_sobres          int,
  p_votos           jsonb,
  p_blanco          int,
  p_nulos           int,
  p_recurridos      int,
  p_impugnados      int,
  p_comando         int,
  p_foto_path       text,
  p_observaciones   text,
  p_pin             text default null
) returns json
language plpgsql security definer set search_path = public as $$
declare
  c          public.config;
  e          public.escuelas;
  prev       public.resultados;
  existe     boolean := false;
  k          text;
  val        jsonb;
  suma       int := 0;
  v_total    int;
  v_cue      text;
  v_nombre   text;
  v_dir      text;
  v_loc      text;
  v_seccion  text;
  v_manual   boolean := false;
  v_codigo   text;
begin
  select * into c from public.config where id = 1;
  if not c.carga_abierta then
    raise exception 'La carga de resultados está cerrada por la administración.';
  end if;
  if coalesce(c.pin_carga, '') <> '' and coalesce(trim(p_pin), '') <> c.pin_carga then
    raise exception 'El PIN de carga no es correcto.';
  end if;

  if p_mesa is null or p_mesa < 1 or p_mesa > 99999 then
    raise exception 'El número de mesa no es válido.';
  end if;
  if length(trim(coalesce(p_fiscal_nombre, ''))) < 3 then
    raise exception 'Falta el nombre del fiscal.';
  end if;
  if p_electores is null or p_votantes is null or p_sobres is null
     or least(p_electores, p_votantes, p_sobres,
              coalesce(p_blanco,0), coalesce(p_nulos,0), coalesce(p_recurridos,0),
              coalesce(p_impugnados,0), coalesce(p_comando,0)) < 0 then
    raise exception 'Revisá los números de control de la mesa.';
  end if;

  -- Votos por agrupación: claves = id de agrupación activa, valores = enteros >= 0
  if p_votos is null or jsonb_typeof(p_votos) <> 'object' then
    raise exception 'Faltan los votos por agrupación.';
  end if;
  for k, val in select * from jsonb_each(p_votos) loop
    if k !~ '^[0-9]+$' or not exists (select 1 from public.agrupaciones where id = k::int and activa) then
      raise exception 'Hay una agrupación que no es válida. Recargá la página.';
    end if;
    if jsonb_typeof(val) <> 'number' or (val #>> '{}')::numeric < 0
       or (val #>> '{}')::numeric <> trunc((val #>> '{}')::numeric) then
      raise exception 'Los votos tienen que ser números enteros.';
    end if;
    suma := suma + (val #>> '{}')::int;
  end loop;
  v_total := suma + coalesce(p_blanco,0) + coalesce(p_nulos,0) + coalesce(p_recurridos,0)
                  + coalesce(p_impugnados,0) + coalesce(p_comando,0);

  -- Escuela: del listado oficial o cargada a mano
  if coalesce(p_escuela_cue, '') <> '' then
    select * into e from public.escuelas where cue = p_escuela_cue;
    if not found then
      raise exception 'No se encontró la escuela elegida. Buscala de nuevo.';
    end if;
    v_cue := e.cue; v_nombre := e.nombre; v_dir := e.direccion; v_loc := e.localidad; v_seccion := e.seccion;
  else
    v_manual  := true;
    v_nombre  := left(trim(coalesce(p_escuela_manual->>'nombre', '')), 150);
    v_dir     := left(trim(coalesce(p_escuela_manual->>'direccion', '')), 200);
    v_loc     := left(trim(coalesce(p_escuela_manual->>'localidad', '')), 100);
    v_seccion := p_escuela_manual->>'seccion';
    if v_nombre = '' or not exists (select 1 from public.secciones where nombre = v_seccion) then
      raise exception 'Completá el nombre del establecimiento y la sección.';
    end if;
  end if;

  -- La foto tiene que haberse subido antes
  if coalesce(p_foto_path, '') = '' or not exists (
       select 1 from storage.objects where bucket_id = 'actas' and name = p_foto_path) then
    raise exception 'No se encontró la foto del acta. Volvé a adjuntarla.';
  end if;

  v_codigo := 'M' || p_mesa || '-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 5));

  -- Si la mesa ya estaba cargada, se guarda la versión anterior en el historial
  select * into prev from public.resultados where mesa = p_mesa;
  existe := found;
  if existe then
    insert into public.resultados_historial (mesa, seccion, datos) values (p_mesa, prev.seccion, to_jsonb(prev));
  end if;

  insert into public.resultados as r (
    mesa, escuela_cue, escuela_nombre, escuela_direccion, escuela_localidad, seccion, escuela_manual,
    fiscal_nombre, fiscal_telefono, electores, votantes, sobres, votos,
    blanco, nulos, recurridos, impugnados, comando, total, foto_path, observaciones, comprobante)
  values (
    p_mesa, v_cue, v_nombre, nullif(v_dir, ''), nullif(v_loc, ''), v_seccion, v_manual,
    left(trim(p_fiscal_nombre), 100), left(nullif(trim(coalesce(p_fiscal_telefono, '')), ''), 40),
    p_electores, p_votantes, p_sobres, p_votos,
    coalesce(p_blanco,0), coalesce(p_nulos,0), coalesce(p_recurridos,0), coalesce(p_impugnados,0), coalesce(p_comando,0),
    v_total, p_foto_path, left(nullif(trim(coalesce(p_observaciones, '')), ''), 1000), v_codigo)
  on conflict (mesa) do update set
    escuela_cue = excluded.escuela_cue, escuela_nombre = excluded.escuela_nombre,
    escuela_direccion = excluded.escuela_direccion, escuela_localidad = excluded.escuela_localidad,
    seccion = excluded.seccion, escuela_manual = excluded.escuela_manual,
    fiscal_nombre = excluded.fiscal_nombre, fiscal_telefono = excluded.fiscal_telefono,
    electores = excluded.electores, votantes = excluded.votantes, sobres = excluded.sobres,
    votos = excluded.votos, blanco = excluded.blanco, nulos = excluded.nulos,
    recurridos = excluded.recurridos, impugnados = excluded.impugnados, comando = excluded.comando,
    total = excluded.total, foto_path = excluded.foto_path, observaciones = excluded.observaciones,
    comprobante = excluded.comprobante,
    verificada = false, verificada_por = null, verificada_en = null,
    correcciones = r.correcciones + 1, actualizado_en = now();

  return json_build_object('comprobante', v_codigo, 'correccion', existe);
end;
$$;

-- Mantener el proyecto activo (lo llama GitHub Actions cada 3 días)
create or replace function public.ping()
returns timestamptz language sql volatile security definer set search_path = public as $$
  update public.config set ultimo_ping = now() where id = 1 returning ultimo_ping;
$$;

-- ---------------------------------------------------------------------
-- 6. FUNCIONES DE ADMINISTRADORES
-- ---------------------------------------------------------------------

-- Perfil del administrador que inició sesión
create or replace function public.mi_perfil()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'user_id', a.user_id, 'usuario', a.usuario, 'nombre', a.nombre, 'es_general', a.es_general,
    'secciones', case when a.es_general then (select json_agg(nombre order by nombre) from public.secciones)
                      else coalesce((select json_agg(seccion order by seccion) from public.admin_secciones s where s.user_id = a.user_id), '[]'::json) end)
  from public.admins a where a.user_id = auth.uid();
$$;

-- Marcar una mesa como verificada (o quitar la marca) con una nota
create or replace function public.verificar_mesa(p_mesa int, p_verificada boolean, p_nota text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_sec text; v_usr text;
begin
  select seccion into v_sec from public.resultados where mesa = p_mesa;
  if v_sec is null or not public.puede_ver(v_sec) then
    raise exception 'No tenés permiso sobre esta mesa.';
  end if;
  select usuario into v_usr from public.admins where user_id = auth.uid();
  update public.resultados set
    verificada = p_verificada,
    verificada_por = case when p_verificada then v_usr end,
    verificada_en  = case when p_verificada then now() end,
    nota_admin = left(nullif(trim(coalesce(p_nota, '')), ''), 500)
  where mesa = p_mesa;
end;
$$;

-- ---------------------------------------------------------------------
-- 7. PERMISOS DE EJECUCIÓN
-- ---------------------------------------------------------------------
revoke all on function public.enviar_resultado(int,text,jsonb,text,text,int,int,int,jsonb,int,int,int,int,int,text,text,text) from public;
revoke all on function public.config_publica()          from public;
revoke all on function public.mesa_cargada(int)         from public;
revoke all on function public.ping()                    from public;
revoke all on function public.mi_perfil()               from public;
revoke all on function public.verificar_mesa(int,boolean,text) from public;
revoke all on function public.es_admin_general()        from public;
revoke all on function public.puede_ver(text)           from public;

grant execute on function public.enviar_resultado(int,text,jsonb,text,text,int,int,int,jsonb,int,int,int,int,int,text,text,text) to anon, authenticated;
grant execute on function public.config_publica()       to anon, authenticated;
grant execute on function public.mesa_cargada(int)      to anon, authenticated;
grant execute on function public.ping()                 to anon, authenticated;
grant execute on function public.mi_perfil()            to authenticated;
grant execute on function public.verificar_mesa(int,boolean,text) to authenticated;
grant execute on function public.es_admin_general()     to anon, authenticated;
grant execute on function public.puede_ver(text)        to authenticated;

-- ---------------------------------------------------------------------
-- 8. TIEMPO REAL (el tablero se actualiza solo)
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'resultados') then
    alter publication supabase_realtime add table public.resultados;
  end if;
end $$;

-- Listo. Seguí con los archivos 02_escuelas_parte_1.sql, 2 y 3.
