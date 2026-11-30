-- ╔══════════════════════════════════════════════════════════════════╗
-- ║  La Patoteca · el plan de jardín queda por confirmar             ║
-- ╚══════════════════════════════════════════════════════════════════╝
--
-- Se puede correr de nuevo sin hacer daño.
--
-- Un plan comprado nace con su cobro pendiente —no hay pasarela— y hasta
-- acá se podía usar desde ese mismo momento: un mes entero de jardín sin
-- haber transferido. La dueña decidió el 11-11-2026 que quede por confirmar
-- hasta que Administración marque el pago, como la reserva de hotel con su
-- abono.
--
-- Tres piezas, y las tres viven en la base porque es donde no se saltan:
--
--   1. `planes.por_confirmar`: el plan existe, pero no se usa.
--   2. `comprar_plan_de_jardin` lo deja en verdadero y
--      `agendar_dia_con_plan` rechaza un plan que lo tenga.
--   3. El disparador `confirmar_el_plan_pagado` lo apaga cuando su cobro
--      pasa a pagado. Que lo haga la base y no la app es lo que deja correr
--      esta migración ANTES que su código sin dejar a nadie trancado: con el
--      código viejo, marcar el pago igual activa el plan.
--
-- Y por eso NO está acoplada, al revés que `planes_y_dia_de_prueba`:
--
--   - Migración sin código nuevo: comprar y pagar funciona entero. Lo único
--     es que la pantalla vieja no dice "por confirmar"; si el dueño intenta
--     usar el plan antes de pagar, la base le contesta con la frase de abajo.
--   - Código nuevo sin migración: se comporta como antes (el plan vale al
--     comprarlo), porque sin la columna nada nace por confirmar.
--
-- Los planes que ya existen NO cambian: la columna nace en falso, así que
-- los comprados antes de hoy siguen valiendo aunque su cobro esté pendiente.
-- Aplicarles la regla sería dejar a un cliente sin su plan a mitad de mes.
-- Si la casa lo quiere igual, es una línea:
--
--   update planes p set por_confirmar = true
--    where p.cerrado_en is null
--      and exists (select 1 from pagos g
--                   where g.concepto = 'plan' and g.referencia_id = p.id
--                     and g.estado = 'pendiente');

alter table planes
  add column if not exists por_confirmar boolean not null default false;

/* ── Comprar: nace por confirmar ──────────────────────────────────── */

-- Igual que la de `planes_y_dia_de_prueba`, con dos cambios: el plan nace
-- por confirmar, y el que se cierra sin haberse pagado se lleva su cobro.
-- Ese nunca se pudo usar: cobrarlo sería cobrarle dos planes a quien cambió
-- de idea —"mejor diez días que cinco"— antes de transferir. Queda
-- reembolsado en cero y no borrado, como toda anulación.
create or replace function comprar_plan_de_jardin(
  perro uuid,
  tipo_de_plan text,
  dias integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  -- NEGOCIO.planes.minimoDias
  minimo_dias constant integer := 5;
  -- PRECIOS.planes.tramosPorDia.0.hastaDias
  hasta_primer_tramo constant integer := 10;
  -- PRECIOS.planes.tramosPorDia.0.precioPorDia
  precio_primer_tramo constant integer := 15000;
  -- PRECIOS.planes.tramosPorDia.1.precioPorDia
  precio_segundo_tramo constant integer := 14000;
  -- PRECIOS.planes.paseLibre
  precio_pase_libre constant integer := 220000;
  f perros;
  hoy date := (now() at time zone 'America/Santiago')::date;
  vence date;
  dias_totales integer;
  precio integer;
  plan jsonb;
  pago jsonb;
begin
  select * into f from perros where id = perro;

  if not found or not coalesce(f.cliente_id = mi_cliente_id() or es_admin(), false) then
    raise exception 'No existe ese perro.';
  end if;
  if tipo_de_plan not in ('dias', 'pase_libre') then
    raise exception 'No existe ese plan.';
  end if;

  vence := (date_trunc('month', hoy) + interval '1 month - 1 day')::date;

  if tipo_de_plan = 'pase_libre' then
    select count(*) into dias_totales
      from generate_series(hoy, vence, interval '1 day') as d
     where extract(isodow from d) < 6;
    precio := precio_pase_libre;
  else
    dias_totales := greatest(minimo_dias, coalesce(dias, minimo_dias));
    precio := dias_totales * case
      when dias_totales <= hasta_primer_tramo then precio_primer_tramo
      else precio_segundo_tramo
    end;
  end if;

  -- El cobro del que se cierra sin pagar, antes de cerrarlo: después ya no
  -- se distingue de uno cerrado hace meses.
  update pagos g set estado = 'reembolsado', monto = 0
   where g.concepto = 'plan'
     and g.estado = 'pendiente'
     and g.referencia_id in (
       select p.id from planes p
        where p.perro_id = f.id
          and p.cerrado_en is null
          and p.por_confirmar
          and p.dias_usados < p.dias_totales
          and p.vence_en >= hoy
     );

  -- Los días no son acumulables: comprar uno nuevo cierra el anterior,
  -- pagado o no.
  update planes set cerrado_en = now()
   where perro_id = f.id
     and cerrado_en is null
     and dias_usados < planes.dias_totales
     and vence_en >= hoy;

  insert into planes as p
    (cliente_id, perro_id, tipo, dias_totales, dias_usados, comprado_en,
     vence_en, precio, por_confirmar)
  values
    (f.cliente_id, f.id, tipo_de_plan, dias_totales, 0, now(), vence, precio,
     true)
  returning to_jsonb(p.*) into plan;

  insert into pagos as g
    (cliente_id, concepto, referencia_id, monto, estado, emitido_en)
  values
    (f.cliente_id, 'plan', (plan->>'id')::uuid, precio, 'pendiente', now())
  returning to_jsonb(g.*) into pago;

  return jsonb_build_object('plan', plan, 'pago', pago);
end $$;

revoke all on function comprar_plan_de_jardin(uuid, text, integer) from public;
grant execute on function comprar_plan_de_jardin(uuid, text, integer) to authenticated;

/* ── Usar un día: solo de un plan pagado ──────────────────────────── */

-- Igual que la de `planes_y_dia_de_prueba`, con una condición más.
create or replace function agendar_dia_con_plan(
  plan uuid,
  nueva_fecha date,
  nuevo_inicio timestamptz,
  nuevo_fin timestamptz,
  la_cotizacion jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  -- NEGOCIO.planes.soloDiasHabiles
  solo_dias_habiles constant boolean := true;
  p planes;
  e estadias_jardin;
  hoy date := (now() at time zone 'America/Santiago')::date;
begin
  select * into p from planes where id = plan for update;

  if not found or not coalesce(p.cliente_id = mi_cliente_id() or es_admin(), false) then
    raise exception 'No existe ese plan.';
  end if;
  -- La misma frase que MENSAJE_PLAN_POR_CONFIRMAR, en lib/rules/planes.ts.
  if p.por_confirmar and p.cerrado_en is null then
    raise exception 'Ese plan está por confirmar: se activa cuando recibamos el pago.';
  end if;
  if p.cerrado_en is not null or p.dias_usados >= p.dias_totales
    or nueva_fecha > p.vence_en then
    raise exception 'Ese plan ya no cubre ese día.';
  end if;
  if solo_dias_habiles and extract(isodow from nueva_fecha) > 5 then
    raise exception 'Los días del plan se usan de lunes a viernes.';
  end if;
  if nueva_fecha < hoy or nuevo_fin <= nuevo_inicio
    or (nuevo_inicio at time zone 'America/Santiago')::date <> nueva_fecha then
    raise exception 'Esa hora no sirve para un día de jardín.';
  end if;
  if exists (
    select 1 from estadias_jardin
     where perro_id = p.perro_id and fecha = nueva_fecha and estado <> 'cancelada'
  ) then
    raise exception 'Ese perro ya tiene el día agendado.';
  end if;

  insert into estadias_jardin
    (cliente_id, perro_id, fecha, inicio_programado, fin_programado, origen,
     plan_id, estado, cotizacion, creada_en)
  values
    (p.cliente_id, p.perro_id, nueva_fecha, nuevo_inicio, nuevo_fin, 'plan',
     p.id, 'esperada', la_cotizacion, now())
  returning * into e;

  update planes set dias_usados = dias_usados + 1
   where id = p.id
  returning * into p;

  return jsonb_build_object('estadia', to_jsonb(e), 'plan', to_jsonb(p));
end $$;

revoke all on function agendar_dia_con_plan(uuid, date, timestamptz, timestamptz, jsonb) from public;
grant execute on function agendar_dia_con_plan(uuid, date, timestamptz, timestamptz, jsonb) to authenticated;

/* ── El pago es lo que lo activa ──────────────────────────────────── */

-- Corre como su dueña y no como quien marca el pago: el cobro lo marca
-- Administración, pero la regla es de la casa y no depende de qué pueda
-- escribir cada rol sobre `planes`.
create or replace function confirmar_el_plan_pagado()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.concepto = 'plan' and new.estado = 'pagado'
    and new.referencia_id is not null then
    update planes set por_confirmar = false
     where id = new.referencia_id and por_confirmar;
  end if;
  return new;
end $$;

drop trigger if exists confirmar_el_plan_pagado on pagos;
create trigger confirmar_el_plan_pagado
  after insert or update of estado on pagos
  for each row execute function confirmar_el_plan_pagado();
