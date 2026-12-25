-- =====================================================================
--  Archivo 3 de 3: crear la ADMINISTRACIÓN GENERAL (primer usuario)
--
--  ANTES de ejecutar esto:
--  1. Supabase → Authentication → Users → "Add user" → "Create new user"
--  2. Email:      general@escrutinio.local   (o el usuario que quieras + @escrutinio.local)
--     Password:   una contraseña segura (mínimo 8 caracteres)
--     Marcá "Auto Confirm User"
--  3. Volvé acá, revisá que el email de abajo sea el mismo y ejecutá (Run).
--
--  Después, desde la app, la administración general crea al resto
--  de los administradores sin volver a entrar a Supabase.
-- =====================================================================

insert into public.admins (user_id, usuario, nombre, es_general)
select id, split_part(email, '@', 1), 'Administración general', true
from auth.users
where email = 'general@escrutinio.local'          -- ← cambiá esto si usaste otro email
on conflict (user_id) do update set es_general = true;

-- Para comprobar que quedó bien (tiene que mostrar una fila):
select usuario, nombre, es_general from public.admins;
