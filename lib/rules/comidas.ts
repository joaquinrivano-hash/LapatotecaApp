/**
 * Las comidas del día: qué hay que servirle a cada perro que está en la
 * casa, comida por comida.
 *
 * La ficha ya dice qué come cada uno (`Alimentacion`), pero de a un perro: a
 * la hora de almuerzo nadie abre quince fichas. Esto lo da vuelta —una
 * lista por comida— y deja fuera lo que no hay que servir.
 *
 * Tres cosas que no son obvias:
 *
 * - **Come el que está en la casa a esa hora.** La ficha cuenta cómo come
 *   el perro en su vida, no en su visita: el de jardín que viene de 9 a 18
 *   almuerza acá aunque también desayune y cene. Sin ese filtro la lista
 *   del desayuno traería a todos los perros del día.
 * - **"No come acá" es una respuesta, no un vacío.** Va en su propia lista,
 *   para que nadie le sirva por las dudas.
 * - **La ficha que no alcanza se dice.** Un perro sin comida anotada, o con
 *   comida pero sin decir en qué comidas, no se puede poner en ninguna
 *   lista. Esconderlo sería dejarlo sin comer: va aparte, con lo que haya.
 */

import { NEGOCIO } from "@/lib/config/negocio";
import {
  describirAlimentacion,
  formatearCantidad,
  pluralizarUnidad,
} from "@/lib/rules/perro";
import { instanteEnHora, minutosEntre } from "@/lib/utils/fecha";
import type {
  Alimentacion,
  Comida,
  FechaISO,
  ID,
  InstanteISO,
  Perro,
  RegistroDeComida,
  ResultadoDeComida,
} from "@/lib/types";

/** En el orden en que se sirven. */
export const COMIDAS_DEL_DIA: readonly Comida[] = ["desayuno", "almuerzo", "cena"];

export const NOMBRE_DE_COMIDA: Record<Comida, string> = {
  desayuno: "Desayuno",
  almuerzo: "Almuerzo",
  cena: "Cena",
};

export type SituacionDeVisita = "por_llegar" | "en_la_casa" | "ya_se_fue";

/** Un perro y las horas en que está hoy en la casa. */
export interface VisitaDelDia {
  perroId: ID;
  linea: "jardin" | "hotel";
  /** Desde cuándo está: la llegada real si ya llegó, la agendada si no. */
  desde: InstanteISO;
  /** Hasta cuándo: el retiro real si ya se fue, el agendado si no. */
  hasta: InstanteISO;
  situacion: SituacionDeVisita;
}

export interface Plato {
  perro: Perro;
  visita: VisitaDelDia;
  /** "Proplan · ½ taza · con 133 g de lata" */
  queServir: string;
  /** Lo que el dueño escribió aparte: "si no come, no insistir". */
  notas?: string;
  /** El detalle de sus alergias, o que las tiene sin detalle. */
  alergias?: string;
  /** Lo que el equipo marcó de este plato, si alguien lo marcó. */
  registro?: RegistroDeComida;
}

export interface ComidaDelDia {
  comida: Comida;
  /** "13:00" */
  hora: string;
  platos: Plato[];
}

export interface FichaQueNoAlcanza {
  perro: Perro;
  visita: VisitaDelDia;
  /** Lo que la ficha sí dice, o que no dice nada. */
  texto: string;
}

export interface DiaDeComidas {
  fecha: FechaISO;
  /** Siempre las tres, en orden, aunque alguna no tenga a nadie. */
  comidas: ComidaDelDia[];
  /** Están en la casa y su ficha no dice qué servirles ni cuándo. */
  porPreguntar: FichaQueNoAlcanza[];
  /** Su dueño dijo que no comen en La Patoteca. */
  noComenAca: { perro: Perro; visita: VisitaDelDia }[];
}

/**
 * Lo que hay que servirle a un perro en ESA comida, o `null` si no le toca.
 *
 * Es la misma información que `describirAlimentacion`, pero de una comida:
 * "½ taza en desayuno y 1 taza en cena" a la hora del desayuno es "½ taza".
 * Leer la línea entera con el plato en la mano es justo la cuenta que esta
 * pantalla viene a ahorrar.
 */
export function describirPlato(
  alimentacion: Alimentacion | undefined,
  comida: Comida,
): string | null {
  if (!alimentacion || alimentacion.noComeAca) return null;

  const raciones = (alimentacion.raciones ?? []).filter((r) =>
    r.comidas.includes(comida),
  );
  if (raciones.length === 0) return null;

  const partes: string[] = [];
  if (!alimentacion.noComePellet && alimentacion.marca) {
    partes.push(alimentacion.marca);
  }
  if (alimentacion.queCome?.trim()) partes.push(alimentacion.queCome.trim());

  const { unidad } = alimentacion;
  for (const racion of raciones) {
    if (racion.cantidad && unidad && unidad !== "otra") {
      partes.push(
        `${formatearCantidad(racion.cantidad)} ${pluralizarUnidad(racion.cantidad, unidad)}`,
      );
    }
  }

  if (alimentacion.mezclarCon?.trim()) {
    partes.push(
      alimentacion.noComePellet
        ? alimentacion.mezclarCon.trim()
        : `con ${alimentacion.mezclarCon.trim()}`,
    );
  }

  // Le toca comer y la ficha no dice qué: se dice así, en vez de devolver
  // `null` y sacarlo de la lista como si no le tocara.
  return partes.length > 0 ? partes.join(" · ") : "Sin cantidad anotada";
}

/** Si la ficha dice en qué comidas come, sea la que sea. */
function diceCuandoCome(alimentacion: Alimentacion | undefined): boolean {
  return (alimentacion?.raciones ?? []).some((r) => r.comidas.length > 0);
}

function alergiasDe(perro: Perro): string | undefined {
  if (!perro.alergias?.tiene) return undefined;
  return perro.alergias.detalle?.trim() || "Tiene alergias, sin detalle anotado";
}

/** Si la visita cubre ese instante. */
function estaA(visita: VisitaDelDia, instante: InstanteISO): boolean {
  return visita.desde <= instante && instante <= visita.hasta;
}

const porNombre = <T extends { perro: Perro }>(a: T, b: T) =>
  a.perro.nombre.localeCompare(b.perro.nombre, "es");

/**
 * Las comidas de un día, a partir de quién está en la casa.
 *
 * Un perro aparece **una vez por comida** aunque tenga dos visitas el mismo
 * día (sale del hotel y vuelve al jardín): se sirve un plato, no dos.
 */
export function comidasDelDia(
  visitas: readonly VisitaDelDia[],
  perros: readonly Perro[],
  fecha: FechaISO,
  registros: readonly RegistroDeComida[] = [],
): DiaDeComidas {
  const porId = new Map(perros.map((p) => [p.id, p]));
  const marcado = new Map(
    registros
      .filter((r) => r.fecha === fecha)
      .map((r) => [`${r.perroId}|${r.comida}`, r]),
  );
  const conPerro = visitas.flatMap((visita) => {
    const perro = porId.get(visita.perroId);
    return perro ? [{ visita, perro }] : [];
  });

  const comidas = COMIDAS_DEL_DIA.map((comida) => {
    const hora = NEGOCIO.comidas.horas[comida];
    const instante = instanteEnHora(fecha, hora);
    const servidos = new Set<ID>();
    const platos: Plato[] = [];

    for (const { visita, perro } of conPerro) {
      if (servidos.has(perro.id) || !estaA(visita, instante)) continue;
      const queServir = describirPlato(perro.alimentacion, comida);
      if (!queServir) continue;
      servidos.add(perro.id);
      platos.push({
        perro,
        visita,
        queServir,
        notas: perro.alimentacion?.notas?.trim() || undefined,
        alergias: alergiasDe(perro),
        registro: marcado.get(`${perro.id}|${comida}`),
      });
    }

    return { comida, hora, platos: platos.sort(porNombre) };
  });

  // Lo de abajo es para quien TODAVÍA puede comer acá: del que ya se fue no
  // queda nada que preguntar ni que cuidar.
  const vistos = new Set<ID>();
  const porPreguntar: FichaQueNoAlcanza[] = [];
  const noComenAca: DiaDeComidas["noComenAca"] = [];

  for (const { visita, perro } of conPerro) {
    if (visita.situacion === "ya_se_fue" || vistos.has(perro.id)) continue;
    vistos.add(perro.id);

    if (perro.alimentacion?.noComeAca) {
      noComenAca.push({ perro, visita });
    } else if (!diceCuandoCome(perro.alimentacion)) {
      porPreguntar.push({
        perro,
        visita,
        texto:
          describirAlimentacion(perro.alimentacion) ??
          "Su ficha no tiene comida anotada",
      });
    }
  }

  return {
    fecha,
    comidas,
    porPreguntar: porPreguntar.sort(porNombre),
    noComenAca: noComenAca.sort(porNombre),
  };
}

/**
 * La comida que viene: la primera con algo que servir cuya hora no pasó
 * hace más del margen. `null` si ya no queda ninguna por hoy.
 *
 * El margen existe porque servir toma un rato: a las 13:20 la comida "que
 * viene" sigue siendo el almuerzo, no la cena.
 */
export function comidaQueViene(
  dia: DiaDeComidas,
  ahora: InstanteISO,
): ComidaDelDia | null {
  return (
    dia.comidas.find(
      (c) =>
        c.platos.length > 0 &&
        minutosEntre(instanteEnHora(dia.fecha, c.hora), ahora) <=
          NEGOCIO.comidas.minutosDeMargen,
    ) ?? null
  );
}

/** Cuántos platos se sirven en el día, entre las tres comidas. */
export function totalDePlatos(dia: DiaDeComidas): number {
  return dia.comidas.reduce((suma, c) => suma + c.platos.length, 0);
}

/* ── Lo que se marcó ───────────────────────────────────────────────── */

/**
 * Las partes del plato que se pueden anotar cuando no se lo comió entero.
 *
 * Son tres y no un número libre: con el plato en la mano nadie distingue
 * un 40% de un 50%, y pedirlo sería pedir un dato inventado.
 */
export const FRACCIONES_DE_COMIDA: readonly number[] = [0.25, 0.5, 0.75];

/**
 * Lo que impide guardar una marca, o `null` si está bien.
 *
 * La fracción va solo con "comió una parte", y tiene que ser una de las
 * que se ofrecen: sin eso, "comió una parte" sin decir cuánta no le sirve
 * a quien lo lea después.
 */
export function revisarMarcaDeComida(
  resultado: ResultadoDeComida,
  fraccion: number | undefined,
): string | null {
  if (resultado !== "comio_parte") return null;
  if (fraccion === undefined || !FRACCIONES_DE_COMIDA.includes(fraccion)) {
    return "Elige cuánto comió: un cuarto, la mitad o tres cuartos.";
  }
  return null;
}

/** "Comió todo" · "Comió ½" · "No comió" · "Pendiente" */
export function describirResultado(
  registro: Pick<RegistroDeComida, "resultado" | "fraccion">,
): string {
  switch (registro.resultado) {
    case "comio":
      return "Comió todo";
    case "comio_parte":
      return registro.fraccion
        ? `Comió ${formatearCantidad(registro.fraccion)}`
        : "Comió una parte";
    case "no_comio":
      return "No comió";
    case "pendiente":
      return "Pendiente";
  }
}

export interface ComidaPendiente {
  comida: Comida;
  hora: string;
  plato: Plato;
}

/**
 * Las comidas que quedaron pendientes: hay que volver a ofrecérselas.
 *
 * Son una tarea, y por eso salen también en la lista de tareas del día. En
 * el orden de las comidas: lo del desayuno lleva más rato esperando que lo
 * del almuerzo.
 */
export function comidasPendientes(dia: DiaDeComidas): ComidaPendiente[] {
  return dia.comidas.flatMap(({ comida, hora, platos }) =>
    platos
      .filter((plato) => plato.registro?.resultado === "pendiente")
      .map((plato) => ({ comida, hora, plato })),
  );
}

export interface ResumenDeComidas {
  /** Platos del día, entre las tres comidas. */
  total: number;
  /** Los que ya tienen respuesta: comió, una parte o no comió. */
  resueltos: number;
  /** Los que quedaron para volver a ofrecer. */
  pendientes: number;
}

export function resumenDeComidas(dia: DiaDeComidas): ResumenDeComidas {
  const platos = dia.comidas.flatMap((c) => c.platos);
  const pendientes = platos.filter(
    (p) => p.registro?.resultado === "pendiente",
  ).length;
  const marcados = platos.filter((p) => p.registro).length;
  return { total: platos.length, resueltos: marcados - pendientes, pendientes };
}
