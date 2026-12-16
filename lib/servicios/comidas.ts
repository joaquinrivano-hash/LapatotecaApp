/**
 * Las comidas del día, para la pantalla del cuidador.
 *
 * Junta quién está hoy en la casa —jardín y hotel— con lo que dice su
 * ficha. La regla de qué le toca a cada uno vive en `lib/rules/comidas.ts`;
 * acá solo se arma la lista de visitas.
 */

import {
  comidasDelDia,
  revisarMarcaDeComida,
  type DiaDeComidas,
  type VisitaDelDia,
} from "@/lib/rules/comidas";
import type { RepositorioPatoteca } from "@/lib/repo/tipos";
import type {
  Comida,
  EstadiaJardin,
  FechaISO,
  ID,
  InstanteISO,
  RegistroDeComida,
  ReservaHotel,
  ResultadoDeComida,
} from "@/lib/types";

/** Una marca que no se puede guardar. El mensaje va tal cual a la pantalla. */
export class ComidaRechazada extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ComidaRechazada";
  }
}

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

export interface ComidasDelDia extends DiaDeComidas {
  /**
   * Si lo marcado se pudo leer. En la nube, mientras no corra la migración
   * de `registros_de_comidas`, no: la lista de qué servir se muestra igual
   * y solo se esconde el marcar. Qué darle de comer a un perro no puede
   * depender de una tabla que sirve para anotar si se lo comió.
   */
  sePuedeMarcar: boolean;
}

/** Todo lo que necesita la pantalla de comidas, en una sola pasada. */
export async function cargarComidasDelDia(
  repo: RepositorioPatoteca,
  fecha: FechaISO,
  ahora: InstanteISO = new Date().toISOString(),
): Promise<ComidasDelDia> {
  const [estadias, reservas, perros, registros] = await Promise.all([
    repo.estadiasJardin.porFecha(fecha),
    repo.reservasHotel.enRango(fecha, fecha),
    repo.perros.listar(),
    repo.registrosDeComidas.porFecha(fecha).catch(() => null),
  ]);

  return {
    ...comidasDelDia(
      visitasDelDia(estadias, reservas, ahora),
      perros,
      fecha,
      registros ?? [],
    ),
    sePuedeMarcar: registros !== null,
  };
}

export interface MarcaDeComida {
  perroId: ID;
  fecha: FechaISO;
  comida: Comida;
  resultado: ResultadoDeComida;
  /** Solo con "comió una parte": cuánto del plato. */
  fraccion?: number;
  /** El nombre con que firma. */
  autorStaff: string;
  autorId?: ID;
}

/**
 * Anota cómo le fue a un perro con una comida.
 *
 * Hay un registro por perro, día y comida, así que marcar de nuevo
 * **corrige** el que había: el que quedó pendiente al almuerzo y comió a
 * las tres pasa a "comió" en el mismo registro, firmado por quien lo cerró.
 * La fracción se borra cuando el resultado deja de ser "una parte": un
 * "comió todo" con un ½ pegado de antes se contradice solo.
 */
export async function marcarComida(
  repo: RepositorioPatoteca,
  marca: MarcaDeComida,
  ahora: InstanteISO = new Date().toISOString(),
): Promise<RegistroDeComida> {
  const problema = revisarMarcaDeComida(marca.resultado, marca.fraccion);
  if (problema) throw new ComidaRechazada(problema);

  const fraccion =
    marca.resultado === "comio_parte" ? marca.fraccion : undefined;
  const delDia = await repo.registrosDeComidas.porFecha(marca.fecha);
  const anterior = delDia.find(
    (r) => r.perroId === marca.perroId && r.comida === marca.comida,
  );

  if (anterior) {
    return repo.registrosDeComidas.actualizar(anterior.id, {
      resultado: marca.resultado,
      fraccion,
      autorStaff: marca.autorStaff,
      autorId: marca.autorId,
      marcadoEn: ahora,
    });
  }

  return repo.registrosDeComidas.crear({
    perroId: marca.perroId,
    fecha: marca.fecha,
    comida: marca.comida,
    resultado: marca.resultado,
    fraccion,
    autorStaff: marca.autorStaff,
    autorId: marca.autorId,
    marcadoEn: ahora,
  });
}
