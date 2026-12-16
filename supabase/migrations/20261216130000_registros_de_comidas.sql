-- ╔══════════════════════════════════════════════════════════════════╗
-- ║  La Patoteca · lo que comió cada perro                           ║
-- ╚══════════════════════════════════════════════════════════════════╝
--
-- Se puede correr de nuevo sin hacer daño.
--
-- Una tabla:
--
--   registros_de_comidas → lo que el equipo marcó de la comida de un perro,
--                          un día: comió, comió una parte, no comió, o
--                          queda pendiente para volver a ofrecérsela.
--                          Uno por perro, día y comida.
--
-- No está acoplada: el código viejo no nombra esta tabla, así que se corre
-- ANTES de publicar. Al revés, sin ella la pantalla de comidas sigue
-- mostrando qué servirle a cada perro, pero no deja marcar.

create table if not exists registros_de_comidas (
  id uuid primary key default gen_random_uuid(),
  perro_id uuid not null references perros (id) on delete cascade,
  fecha date not null,
  comida text not null check (comida in ('desayuno', 'almuerzo', 'cena')),
  resultado text not null
    check (resultado in ('comio', 'comio_parte', 'no_comio', 'pendiente')),
  -- Solo con 'comio_parte': cuánto comió del plato.
  fraccion numeric check (fraccion is null or (fraccion > 0 and fraccion < 1)),
  autor_staff text not null,
  autor_id uuid references perfiles (id) on delete set null,
  marcado_en timestamptz not null default now(),
  -- Un perro tiene un solo resultado por comida: cambiar de opinión
  -- actualiza la fila, no agrega otra. Y si dos celulares marcan a la
  -- vez, el segundo choca acá en vez de dejar dos respuestas.
  unique (perro_id, fecha, comida)
);

create index if not exists registros_de_comidas_por_fecha
  on registros_de_comidas (fecha);

alter table registros_de_comidas enable row level security;

-- El proyecto no expone tablas nuevas solo: hay que nombrarlas.
grant select, insert, update, delete on registros_de_comidas to authenticated;

drop policy if exists "el equipo ve lo marcado de las comidas"
  on registros_de_comidas;
create policy "el equipo ve lo marcado de las comidas"
  on registros_de_comidas
  for select using (es_equipo());

drop policy if exists "el equipo marca las comidas" on registros_de_comidas;
create policy "el equipo marca las comidas" on registros_de_comidas
  for insert with check (es_equipo());

/*
 * Cualquiera del equipo corrige lo marcado, no solo quien lo marcó: el
 * perro que quedó pendiente al almuerzo lo cierra el turno de la tarde.
 * Por eso cambiar de opinión es un `update` y no un borrado, que acá es
 * solo de Administración.
 */
drop policy if exists "el equipo corrige lo marcado de las comidas"
  on registros_de_comidas;
create policy "el equipo corrige lo marcado de las comidas"
  on registros_de_comidas
  for update using (es_equipo()) with check (es_equipo());

drop policy if exists "administracion borra lo marcado de las comidas"
  on registros_de_comidas;
create policy "administracion borra lo marcado de las comidas"
  on registros_de_comidas
  for delete using (es_admin());

/*
 * La firma la pone la base, igual que en las tareas diarias: sin esto,
 * alguien del equipo podría atribuirle a otra persona un plato que no
 * sirvió. Administración sí puede escribir cualquiera: corrige registros.
 */
create or replace function firmar_el_registro_de_comida()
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

drop trigger if exists al_marcar_una_comida on registros_de_comidas;
create trigger al_marcar_una_comida
  before insert or update on registros_de_comidas
  for each row execute function firmar_el_registro_de_comida();
