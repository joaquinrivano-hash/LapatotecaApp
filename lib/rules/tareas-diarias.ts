/**
 * Las tareas diarias: qué toca hoy y en qué va cada una.
 *
 * Tres preguntas, las tres puras:
 *   · ¿esta tarea toca este día? (`tocaEseDia`)
 *   · ¿cómo va el día? (`tareasDelDia`, `resumenDelDia`)
 *   · ¿está bien armada? (`revisarTareaDiaria`)
 *
 * La hora es RECOMENDADA. Ordena la lista y avisa cuando ya pasó, pero no
 * bloquea ni castiga: con veinte perros en la casa el desayuno se da cuando
 * se puede, y una pantalla que retara por diez minutos se dejaría de abrir.
 */

import { NEGOCIO } from "@/lib/config/negocio";
import {
  diaDeSemana,
  diasEntre,
  fechaISO,
  minutosDelDia,
  minutosDesdeHHMM,
  sumarDias,
} from "@/lib/utils/fecha";
import type {
  FechaISO,
  InstanteISO,
  RegistroDeTareaDiaria,
  TareaDiaria,
} from "@/lib/types";

/** De lunes a domingo, que es como se lee una semana en Chile. */
export const DIAS_DE_LA_SEMANA = [
  // Dos letras y no una: con una sola, martes y miércoles son la misma.
  { dia: 1, nombre: "lunes", corto: "Lu" },
  { dia: 2, nombre: "martes", corto: "Ma" },
  { dia: 3, nombre: "miércoles", corto: "Mi" },
  { dia: 4, nombre: "jueves", corto: "Ju" },
  { dia: 5, nombre: "viernes", corto: "Vi" },
  { dia: 6, nombre: "sábado", corto: "Sá" },
  { dia: 0, nombre: "domingo", corto: "Do" },
] as const;

const ORDEN_DEL_DIA = new Map<number, number>(
  DIAS_DE_LA_SEMANA.map(({ dia }, i) => [dia, i]),
);

/** El lunes de la semana de esa fecha. */
export function lunesDe(fecha: FechaISO): FechaISO {
  // 0 = domingo: el domingo cierra la semana, no la abre.
  const desdeElLunes = (diaDeSemana(fecha) + 6) % 7;
  return sumarDias(fecha, -desdeElLunes);
}

/** Cuántas semanas hay entre la semana de una fecha y la de otra. */
function semanasEntre(desde: FechaISO, hasta: FechaISO): number {
  return Math.round(diasEntre(lunesDe(desde), lunesDe(hasta)) / 7);
}

/**
 * ¿Esta tarea toca ese día?
 *
 * La periodicidad se cuenta por SEMANAS del calendario y no por días desde
 * `desde`: "los martes y viernes, cada dos semanas" tiene que dar el martes
 * y el viernes de la misma semana. Contando días, una tarea creada un
 * miércoles tocaría el viernes de una semana y el martes de la siguiente.
 */
export function tocaEseDia(tarea: TareaDiaria, fecha: FechaISO): boolean {
  if (!tarea.activa) return false;
  if (fecha < tarea.desde) return false;
  if (!tarea.diasDeLaSemana.includes(diaDeSemana(fecha))) return false;

  const cada = Math.max(1, tarea.cadaSemanas);
  return semanasEntre(tarea.desde, fecha) % cada === 0;
}

/**
 * La próxima vez que toca, desde `desde` inclusive. `null` si no toca nunca
 * (archivada, o sin días).
 */
export function proximaVez(
  tarea: TareaDiaria,
  desde: FechaISO,
): FechaISO | null {
  if (!tarea.activa || tarea.diasDeLaSemana.length === 0) return null;

  const inicio = desde < tarea.desde ? tarea.desde : desde;
  // Una vuelta entera de la periodicidad alcanza: si en ese tramo no tocó,
  // no va a tocar.
  const tope = 7 * Math.max(1, tarea.cadaSemanas) + 7;
  for (let i = 0; i <= tope; i++) {
    const dia = sumarDias(inicio, i);
    if (tocaEseDia(tarea, dia)) return dia;
  }
  return null;
}

/* ── El día ────────────────────────────────────────────────────────── */

export type EstadoDeTarea = "hecha" | "pendiente";

export interface TareaDeHoy {
  /** Para la lista: una tarea con tres horas son tres filas. */
  clave: string;
  tarea: TareaDiaria;
  /** "HH:mm", o "" si no tiene hora. */
  hora: string;
  estado: EstadoDeTarea;
  /** Quién la marcó y cuándo, si está hecha. */
  registro?: RegistroDeTareaDiaria;
  /** Sigue pendiente y su hora recomendada ya pasó, con margen. */
  pasoSuHora: boolean;
}

/** El registro que vale para una tarea y una hora: el último que se tocó. */
function registroDe(
  registros: readonly RegistroDeTareaDiaria[],
  tareaId: string,
  fecha: FechaISO,
  hora: string,
): RegistroDeTareaDiaria | undefined {
  return registros
    .filter(
      (r) => r.tareaId === tareaId && r.fecha === fecha && r.hora === hora,
    )
    .sort((a, b) => b.marcadoEn.localeCompare(a.marcadoEn))[0];
}

/**
 * Las tareas de un día, en el orden en que conviene hacerlas.
 *
 * Primero las que tienen hora, por hora; al final las que no, porque "en
 * algún momento" no compite con "a las nueve". A igual hora manda el orden
 * que les dio Administración.
 */
export function tareasDelDia(
  tareas: readonly TareaDiaria[],
  registros: readonly RegistroDeTareaDiaria[],
  fecha: FechaISO,
  ahora: InstanteISO,
): TareaDeHoy[] {
  const esHoy = fechaISO(ahora) === fecha;
  const yaPaso = fechaISO(ahora) > fecha;
  const minutosDeAhora = minutosDelDia(ahora);

  return tareas
    .filter((tarea) => tocaEseDia(tarea, fecha))
    .flatMap((tarea) => {
      const horas =
        tarea.horasRecomendadas.length > 0 ? tarea.horasRecomendadas : [""];
      return horas.map((hora): TareaDeHoy => {
        const registro = registroDe(registros, tarea.id, fecha, hora);
        const estado: EstadoDeTarea =
          registro?.estado === "hecha" ? "hecha" : "pendiente";

        const suHoraPaso =
          hora !== "" &&
          (yaPaso ||
            (esHoy &&
              minutosDeAhora >
                minutosDesdeHHMM(hora) +
                  NEGOCIO.tareasDiarias.minutosDeMargen));

        return {
          clave: `${tarea.id}@${hora}`,
          tarea,
          hora,
          estado,
          registro: estado === "hecha" ? registro : undefined,
          pasoSuHora: estado === "pendiente" && suHoraPaso,
        };
      });
    })
    .sort(
      (a, b) =>
        // Sin hora va al final: "99:99" ordena después de cualquier hora.
        (a.hora || "99:99").localeCompare(b.hora || "99:99") ||
        a.tarea.orden - b.tarea.orden ||
        a.tarea.titulo.localeCompare(b.tarea.titulo),
    );
}

export interface ResumenDeTareas {
  total: number;
  hechas: number;
  /** Lo primero que falta, que es lo que el cuidador quiere saber. */
  siguiente: TareaDeHoy | null;
  /** Cuántas siguen pendientes con su hora ya pasada. */
  pasadas: number;
}

export function resumenDelDia(tareas: readonly TareaDeHoy[]): ResumenDeTareas {
  const pendientes = tareas.filter((t) => t.estado === "pendiente");
  return {
    total: tareas.length,
    hechas: tareas.length - pendientes.length,
    siguiente: pendientes[0] ?? null,
    pasadas: pendientes.filter((t) => t.pasoSuHora).length,
  };
}

/* ── En palabras ───────────────────────────────────────────────────── */

function enLista(partes: string[]): string {
  if (partes.length <= 1) return partes.join("");
  return `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;
}

/** "todos los días", "de lunes a viernes", "martes y viernes". */
export function describirDias(dias: readonly number[]): string {
  const ordenados = [...new Set(dias)].sort(
    (a, b) => (ORDEN_DEL_DIA.get(a) ?? 9) - (ORDEN_DEL_DIA.get(b) ?? 9),
  );
  const clave = ordenados.join(",");

  if (ordenados.length === 0) return "ningún día";
  if (ordenados.length === 7) return "todos los días";
  if (clave === "1,2,3,4,5") return "de lunes a viernes";
  if (clave === "6,0") return "sábados y domingos";

  return enLista(
    ordenados.map(
      (dia) => DIAS_DE_LA_SEMANA.find((d) => d.dia === dia)?.nombre ?? "",
    ),
  );
}

/** "todas las semanas", "cada 2 semanas". */
export function describirPeriodicidad(cadaSemanas: number): string {
  return cadaSemanas <= 1 ? "todas las semanas" : `cada ${cadaSemanas} semanas`;
}

/** Todo junto, para una línea: "Martes y viernes · cada 2 semanas · 10:30". */
export function describirCuando(tarea: TareaDiaria): string {
  const dias = describirDias(tarea.diasDeLaSemana);
  const partes = [dias.charAt(0).toUpperCase() + dias.slice(1)];
  if (tarea.cadaSemanas > 1) {
    partes.push(describirPeriodicidad(tarea.cadaSemanas));
  }
  if (tarea.horasRecomendadas.length > 0) {
    partes.push(tarea.horasRecomendadas.join(", "));
  }
  return partes.join(" · ");
}

/* ── Armarla ───────────────────────────────────────────────────────── */

export type DatosDeTareaDiaria = Pick<
  TareaDiaria,
  | "titulo"
  | "instrucciones"
  | "diasDeLaSemana"
  | "horasRecomendadas"
  | "cadaSemanas"
  | "desde"
>;

const HORA_VALIDA = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Lo que le falta a una tarea para poder guardarse. Vacío es que está bien. */
export function revisarTareaDiaria(datos: DatosDeTareaDiaria): string[] {
  const faltas: string[] = [];

  if (datos.titulo.trim() === "") faltas.push("Ponle un nombre a la tarea.");
  if (datos.diasDeLaSemana.length === 0) {
    faltas.push("Elige al menos un día de la semana.");
  }
  if (datos.diasDeLaSemana.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) {
    faltas.push("Hay un día de la semana que no existe.");
  }
  if (datos.horasRecomendadas.some((h) => !HORA_VALIDA.test(h))) {
    faltas.push("Hay una hora mal escrita: va como 09:30.");
  }
  if (new Set(datos.horasRecomendadas).size !== datos.horasRecomendadas.length) {
    faltas.push("Hay una hora repetida.");
  }
  if (!Number.isInteger(datos.cadaSemanas) || datos.cadaSemanas < 1) {
    faltas.push("La periodicidad tiene que ser de una semana o más.");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datos.desde)) {
    faltas.push("Falta desde qué día empieza.");
  }

  return faltas;
}

/** Los datos tal como se guardan: sin espacios de más y con las horas en orden. */
export function ordenarDatosDeTarea(
  datos: DatosDeTareaDiaria,
): DatosDeTareaDiaria {
  const instrucciones = datos.instrucciones?.trim();
  return {
    titulo: datos.titulo.trim(),
    instrucciones: instrucciones ? instrucciones : undefined,
    diasDeLaSemana: [...new Set(datos.diasDeLaSemana)].sort((a, b) => a - b),
    horasRecomendadas: [...datos.horasRecomendadas].sort(),
    cadaSemanas: datos.cadaSemanas,
    desde: datos.desde,
  };
}
