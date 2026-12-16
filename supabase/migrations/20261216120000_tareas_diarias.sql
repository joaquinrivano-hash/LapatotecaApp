-- ╔══════════════════════════════════════════════════════════════════╗
-- ║  La Patoteca · las tareas diarias del equipo                     ║
-- ╚══════════════════════════════════════════════════════════════════╝
--
-- Se puede correr de nuevo sin hacer daño.
--
-- Dos tablas:
--
--   tareas_diarias              → lo que hay que hacer en la casa y cuándo
--                                 toca: qué días de la semana, cada cuántas
--                                 semanas y a qué hora conviene. Las arma
--                                 Administración.
--   registros_de_tareas_diarias → lo que el equipo fue marcando, día por
--                                 día. Uno por tarea, día y hora.
--
-- No está acoplada: el código viejo no nombra estas tablas, así que se
-- puede correr antes de publicar. Al revés, sin ella las pantallas de
-- tareas dicen que no pudieron cargar; el resto de la app sigue igual.

create table if not exists tareas_diarias (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  instrucciones text,
  -- 0 = domingo … 6 = sábado.
  dias_de_la_semana int[] not null default '{}',
  -- "HH:mm". Varias = se hace varias veces ese día. Vacío = sin hora.
  horas_recomendadas text[] not null default '{}',
  -- 1 = todas las semanas, 2 = semana por medio.
  cada_semanas int not null default 1 check (cada_semanas >= 1),
  -- Desde qué día existe, y desde qué semana se cuenta la periodicidad.
  desde date not null default current_date,
  activa boolean not null default true,
  orden int not null default 0,
  creada_en timestamptz not null default now()
);

create index if not exists tareas_diarias_activas on tareas_diarias (activa);

create table if not exists registros_de_tareas_diarias (
  id uuid primary key default gen_random_uuid(),
  tarea_id uuid not null references tareas_diarias (id) on delete cascade,
  fecha date not null,
  -- La hora recomendada que se marcó, o '' si la tarea no tiene hora.
  hora text not null default '',
  estado text not null check (estado in ('hecha', 'pendiente')),
  autor_staff text not null,
  autor_id uuid references perfiles (id) on delete set null,
  marcado_en timestamptz not null default now()
);

create index if not exists registros_de_tareas_diarias_por_fecha
  on registros_de_tareas_diarias (fecha);

alter table tareas_diarias enable row level security;
alter table registros_de_tareas_diarias enable row level security;

-- El proyecto no expone tablas nuevas solo: hay que nombrarlas.
grant select, insert, update, delete on tareas_diarias to authenticated;
grant select, insert, update, delete on registros_de_tareas_diarias to authenticated;

/* ── tareas_diarias ───────────────────────────────────────────────── */

-- El equipo ve la lista entera: es su trabajo del día.
drop policy if exists "el equipo ve las tareas diarias" on tareas_diarias;
create policy "el equipo ve las tareas diarias" on tareas_diarias
  for select using (es_equipo());

-- Qué se hace y cuándo lo decide Administración. Si el turno pudiera
-- editar la lista, una tarea sin hacer se arreglaría borrándola.
drop policy if exists "administracion arma las tareas diarias" on tareas_diarias;
create policy "administracion arma las tareas diarias" on tareas_diarias
  for all using (es_admin()) with check (es_admin());

/* ── registros_de_tareas_diarias ──────────────────────────────────── */

drop policy if exists "el equipo ve lo marcado de las tareas"
  on registros_de_tareas_diarias;
create policy "el equipo ve lo marcado de las tareas"
  on registros_de_tareas_diarias
  for select using (es_equipo());

drop policy if exists "el equipo marca las tareas"
  on registros_de_tareas_diarias;
create policy "el equipo marca las tareas"
  on registros_de_tareas_diarias
  for insert with check (es_equipo());

/*
 * Cualquiera del equipo corrige lo marcado, no solo quien lo marcó: el día
 * es uno solo y lo comparten los turnos. Por eso desmarcar es un `update`
 * a 'pendiente' y no un borrado, que acá es solo de Administración.
 */
drop policy if exists "el equipo corrige lo marcado de las tareas"
  on registros_de_tareas_diarias;
create policy "el equipo corrige lo marcado de las tareas"
  on registros_de_tareas_diarias
  for update using (es_equipo()) with check (es_equipo());

drop policy if exists "administracion borra lo marcado de las tareas"
  on registros_de_tareas_diarias;
create policy "administracion borra lo marcado de las tareas"
  on registros_de_tareas_diarias
  for delete using (es_admin());

/*
 * La firma la pone la base, igual que firmar_la_marca: sin esto, alguien
 * del equipo podría atribuirle a otra persona una tarea que no hizo
 * escribiendo otro id desde la consola. Administración sí puede escribir
 * cualquiera: corrige registros.
 */
create or replace function firmar_el_registro_de_tarea_diaria()
returns trigger
language plpgsql
as $$
begin
  if es_admin() then
    return new;
  end if;
  new.autor_id := auth.uid();
  return new;
end;
$$;

drop trigger if exists al_marcar_una_tarea_diaria on registros_de_tareas_diarias;
create trigger al_marcar_una_tarea_diaria
  before insert or update on registros_de_tareas_diarias
  for each row execute function firmar_el_registro_de_tarea_diaria();
