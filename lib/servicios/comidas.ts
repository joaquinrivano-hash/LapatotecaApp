/**
 * Las comidas del día, para la pantalla del cuidador.
 *
 * Junta quién está hoy en la casa —jardín y hotel— con lo que dice su
 * ficha. La regla de qué le toca a cada uno vive en `lib/rules/comidas.ts`;
 * acá solo se arma la lista de visitas.
 */

import {
  comidasDelDia,
  type DiaDeComidas,
  type VisitaDelDia,
} from "@/lib/rules/comidas";
import type { RepositorioPatoteca } from "@/lib/repo/tipos";
import type {
  EstadiaJardin,
  FechaISO,
  InstanteISO,
  ReservaHotel,
} from "@/lib/types";

/** El más tarde de los dos. */
const elMayor = (a: InstanteISO, b: InstanteISO) => (a > b ? a : b);

/**
 * Las horas en que cada perro está hoy en la casa.
 *
 * - **Por llegar**: las horas agendadas, que es lo único que se sabe.
 * - **En la casa**: desde que llegó de verdad. Y hasta el retiro agendado
 *   **o hasta ahora, lo que sea más tarde**: el perro que debía irse a las
 *   18:00 y sigue acá a las 19:30 también cena.
 * - **Ya se fue**: las horas reales. Lo que comió antes de irse sigue en la
 *   lista, apagado; lo de después no aparece.
 *
 * El que canceló o no llegó no está: no hay plato que servirle.
 */
export function visitasDelDia(
  estadias: readonly EstadiaJardin[],
  reservas: readonly ReservaHotel[],
  ahora: InstanteISO,
): VisitaDelDia[] {
  const visitas: VisitaDelDia[] = [];

  for (const e of estadias) {
    if (e.estado === "cancelada" || e.estado === "no_show") continue;
    if (e.estado === "esperada") {
      visitas.push({
        perroId: e.perroId,
        linea: "jardin",
        desde: e.inicioProgramado,
        hasta: e.finProgramado,
        situacion: "por_llegar",
      });
    } else if (e.estado === "presente") {
      visitas.push({
        perroId: e.perroId,
        linea: "jardin",
        desde: e.inicioReal ?? e.inicioProgramado,
        hasta: elMayor(e.finProgramado, ahora),
        situacion: "en_la_casa",
      });
    } else {
      visitas.push({
        perroId: e.perroId,
        linea: "jardin",
        desde: e.inicioReal ?? e.inicioProgramado,
        hasta: e.finReal ?? e.finProgramado,
        situacion: "ya_se_fue",
      });
    }
  }

  for (const r of reservas) {
    if (r.estado === "cancelada" || r.estado === "no_show") continue;
    if (r.estado === "pendiente" || r.estado === "confirmada") {
      visitas.push({
        perroId: r.perroId,
        linea: "hotel",
        desde: r.inicioProgramado,
        hasta: r.finProgramado,
        situacion: "por_llegar",
      });
    } else if (r.estado === "en_curso") {
      visitas.push({
        perroId: r.perroId,
        linea: "hotel",
        desde: r.inicioReal ?? r.inicioProgramado,
        hasta: elMayor(r.finProgramado, ahora),
        situacion: "en_la_casa",
      });
    } else {
      visitas.push({
        perroId: r.perroId,
        linea: "hotel",
        desde: r.inicioReal ?? r.inicioProgramado,
        hasta: r.finReal ?? r.finProgramado,
        situacion: "ya_se_fue",
      });
    }
  }

  return visitas;
}

/** Todo lo que necesita la pantalla de comidas, en una sola pasada. */
export async function cargarComidasDelDia(
  repo: RepositorioPatoteca,
  fecha: FechaISO,
  ahora: InstanteISO = new Date().toISOString(),
): Promise<DiaDeComidas> {
  const [estadias, reservas, perros] = await Promise.all([
    repo.estadiasJardin.porFecha(fecha),
    repo.reservasHotel.enRango(fecha, fecha),
    repo.perros.listar(),
  ]);

  return comidasDelDia(visitasDelDia(estadias, reservas, ahora), perros, fecha);
}
