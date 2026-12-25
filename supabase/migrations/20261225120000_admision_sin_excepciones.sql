-- ╔══════════════════════════════════════════════════════════════════╗
-- ║  La Patoteca · el peso y la castración, sin excepciones          ║
-- ╚══════════════════════════════════════════════════════════════════╝
--
-- Se puede correr de nuevo sin hacer daño.
--
-- Lo definió la dueña el 25-12-2026: no se aceptan perros de más de 20 kg
-- y no se registran machos sin esterilizar. "No hay opción": se acaban las
-- dos excepciones que existían.
--
--   · La habilitación por peso. Administración podía recibir a un perro
--     que pasara del máximo (`perros.excepcion_peso`). La columna se queda
--     —hay fichas que la traen— pero ya no habilita nada.
--   · La edad de castración. Al macho de menos de 7 meses no se le exigía.
--
-- Dos cosas:
--
--   revisar_admision                  → redefinida: la que corre en todo lo
--                                       que agenda un dueño. Su versión
--                                       anterior está en
--                                       `lo_que_el_dueno_no_se_salta`.
--   solo_se_inscribe_lo_que_se_recibe → disparador nuevo: el dueño no
--                                       inscribe un perro que nunca va a
--                                       poder agendar.
--
-- No está acoplada, pero tiene un orden: se corre DESPUÉS de publicar su
-- código. El código nuevo ya rechaza estas altas antes de crear la cuenta
-- de acceso; con el código viejo y esta migración, un alta con sobrepeso
-- crearía la cuenta y la ficha del cliente y recién ahí fallaría el perro.
--
-- Si alguna vez se vuelve a correr `lo_que_el_dueno_no_se_salta` suelto,
-- hay que correr esta después: aquel archivo trae la regla anterior.

/* ── La admisión, leída por la base ───────────────────────────────── */

-- Los BLOQUEOS de `evaluarAdmision`, y solo esos. Igual que antes, menos
-- las dos excepciones.
create or replace function revisar_admision(f perros, el_dia date, es_dia_de_prueba boolean)
returns void
language plpgsql
stable
as $$
declare
  -- NEGOCIO.admision.pesoMaximoKg
  peso_maximo constant numeric := 20;
  -- NEGOCIO.admision.esterilizacionObligatoriaEnMachos
  machos_castrados constant boolean := true;
  obligatorias text[];
  tipo text;
  ultima jsonb;
begin
  if not es_dia_de_prueba
     and coalesce(f.dia_de_prueba->>'estado', 'pendiente') <> 'aprobado' then
    raise exception 'Falta el día de prueba aprobado.';
  end if;

  -- `excedePeso`: sin mirar `excepcion_peso`.
  if f.peso_kg > peso_maximo then
    raise exception 'Pasa del peso que recibimos.';
  end if;

  -- `faltaCastracion`: sin mirar la edad.
  if machos_castrados and f.sexo = 'macho' and not f.esterilizado then
    raise exception 'Los machos deben estar castrados.';
  end if;

  if f.desparasitado_hasta is not null and f.desparasitado_hasta < el_dia then
    raise exception 'La desparasitación está vencida.';
  end if;

  if f.sociable is false then
    raise exception 'No está evaluado como sociable.';
  end if;

  select vacunas_obligatorias into obligatorias from configuracion limit 1;
  foreach tipo in array coalesce(obligatorias, '{}') loop
    select v into ultima
      from jsonb_array_elements(coalesce(f.vacunas, '[]')) v
     where v->>'tipo' = tipo
     order by v->>'fechaAplicacion' desc
     limit 1;
    if ultima is null or (ultima->>'fechaVencimiento')::date < el_dia then
      raise exception 'Falta la vacuna % vigente.', tipo;
    end if;
  end loop;
end $$;

/* ── Lo que no se inscribe ────────────────────────────────────────── */

-- `impedimentosDeInscripcion`, para el dueño que escribe con la consola
-- abierta: la app ya no lo deja llegar hasta acá.
--
-- Solo al INSCRIBIR. Corregir el peso de un perro que ya es de la casa
-- sigue siendo del dueño —es su ficha, y que suba es un hecho—; con más
-- de 20 kg deja de poder agendar, que es lo que cuida `revisar_admision`.
-- El sexo y la castración ya no los puede tocar después
-- (`proteger_ficha_de_la_casa`).
--
-- Solo al dueño. El equipo y Administración no pasan por acá, igual que
-- en el resto de los disparadores: el alta desde Clientes la revisa la
-- app, y restaurar un respaldo tiene que poder traer de vuelta a un perro
-- que subió de peso después de inscribirse.
create or replace function solo_se_inscribe_lo_que_se_recibe()
returns trigger
language plpgsql
as $$
declare
  -- NEGOCIO.admision.pesoMaximoKg
  peso_maximo constant numeric := 20;
  -- NEGOCIO.admision.esterilizacionObligatoriaEnMachos
  machos_castrados constant boolean := true;
begin
  if not es_dueno() then
    return new;
  end if;

  if new.peso_kg > peso_maximo then
    raise exception 'Recibimos perros de hasta % kg.', peso_maximo;
  end if;

  if machos_castrados and new.sexo = 'macho' and not new.esterilizado then
    raise exception 'Los machos tienen que estar castrados para inscribirse.';
  end if;

  return new;
end $$;

drop trigger if exists solo_se_inscribe_lo_que_se_recibe on perros;
create trigger solo_se_inscribe_lo_que_se_recibe
  before insert on perros
  for each row execute function solo_se_inscribe_lo_que_se_recibe();
