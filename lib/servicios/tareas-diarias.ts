/**
 * Las tareas diarias: lo que el cuidador ve y marca, y lo que Administración
 * arma.
 *
 * Las reglas —qué toca cada día, en qué orden, qué falta— viven en
 * `lib/rules/tareas-diarias.ts`. Acá se juntan con el repositorio.
 */

import { NEGOCIO } from "@/lib/config/negocio";
import type { RepositorioPatoteca } from "@/lib/repo/tipos";
import {
  ordenarDatosDeTarea,
  resumenDelDia,
  revisarTareaDiaria,
  tareasDelDia,
  tocaEseDia,
  type DatosDeTareaDiaria,
  type ResumenDeTareas,
  type TareaDeHoy,
} from "@/lib/rules/tareas-diarias";
import { fechaISO } from "@/lib/utils/fecha";
import type {
  FechaISO,
  ID,
  InstanteISO,
  RegistroDeTareaDiaria,
  TareaDiaria,
} from "@/lib/types";

/** Algo que no se puede hacer, con el motivo dicho para la pantalla. */
export class TareaRechazada extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "TareaRechazada";
  }
}

/* ── El día del cuidador ───────────────────────────────────────────── */

export interface DiaDeTareas {
  fecha: FechaISO;
  tareas: TareaDeHoy[];
  resumen: ResumenDeTareas;
}

/** Las tareas de un día con lo que ya se marcó. */
export async function cargarTareasDelDia(
  repo: RepositorioPatoteca,
  fecha: FechaISO,
  ahora: InstanteISO = new Date().toISOString(),
): Promise<DiaDeTareas> {
  const [tareas, registros] = await Promise.all([
    repo.tareasDiarias.listar(),
    repo.registrosDeTareasDiarias.porFecha(fecha),
  ]);

  const delDia = tareasDelDia(tareas, registros, fecha, ahora);
  return { fecha, tareas: delDia, resumen: resumenDelDia(delDia) };
}

export interface MarcaDeTarea {
  tareaId: ID;
  fecha: FechaISO;
  /** La hora recomendada que se marca, o "" si la tarea no tiene. */
  hora: string;
  hecha: boolean;
  /** El nombre con que firma. */
  autorStaff: string;
  autorId?: ID;
  ahora?: InstanteISO;
}

/**
 * Marca una tarea como hecha, o la desmarca.
 *
 * Hay un solo registro por tarea, día y hora, y se corrige en el lugar:
 * desmarcar lo deja `pendiente` en vez de borrarlo. Con un borrado, lo que
 * marcó José y desmarca Flo dependería de quién tiene permiso para borrar
 * qué; con un cambio de estado, el último que tocó es el que vale y queda
 * dicho quién fue.
 */
export async function marcarTarea(
  repo: RepositorioPatoteca,
  marca: MarcaDeTarea,
): Promise<RegistroDeTareaDiaria> {
  const ahora = marca.ahora ?? new Date().toISOString();

  const tarea = await repo.tareasDiarias.obtener(marca.tareaId);
  if (!tarea) throw new TareaRechazada("Esa tarea ya no existe.");
  if (!tocaEseDia(tarea, marca.fecha)) {
    throw new TareaRechazada(`"${tarea.titulo}" no toca ese día.`);
  }
  if (marca.fecha > fechaISO(ahora)) {
    throw new TareaRechazada("Todavía no llega ese día: no se puede marcar.");
  }
  const horas =
    tarea.horasRecomendadas.length > 0 ? tarea.horasRecomendadas : [""];
  if (!horas.includes(marca.hora)) {
    throw new TareaRechazada(`"${tarea.titulo}" no tiene esa hora.`);
  }

  const delDia = await repo.registrosDeTareasDiarias.porFecha(marca.fecha);
  const anterior = delDia
    .filter((r) => r.tareaId === marca.tareaId && r.hora === marca.hora)
    .sort((a, b) => b.marcadoEn.localeCompare(a.marcadoEn))[0];

  const cambios = {
    estado: marca.hecha ? ("hecha" as const) : ("pendiente" as const),
    autorStaff: marca.autorStaff,
    autorId: marca.autorId,
    marcadoEn: ahora,
  };

  if (anterior) {
    return repo.registrosDeTareasDiarias.actualizar(anterior.id, cambios);
  }
  return repo.registrosDeTareasDiarias.crear({
    tareaId: marca.tareaId,
    fecha: marca.fecha,
    hora: marca.hora,
    ...cambios,
  });
}

/* ── Lo que arma Administración ────────────────────────────────────── */

/** Todas, con las activas primero y en su orden. */
export async function listarTareasDiarias(
  repo: RepositorioPatoteca,
): Promise<TareaDiaria[]> {
  const tareas = await repo.tareasDiarias.listar();
  return [...tareas].sort(
    (a, b) =>
      Number(b.activa) - Number(a.activa) ||
      a.orden - b.orden ||
      a.titulo.localeCompare(b.titulo),
  );
}

function validar(datos: DatosDeTareaDiaria): DatosDeTareaDiaria {
  const ordenados = ordenarDatosDeTarea(datos);
  const faltas = revisarTareaDiaria(ordenados);
  if (faltas.length > 0) throw new TareaRechazada(faltas.join(" "));
  return ordenados;
}

export async function crearTareaDiaria(
  repo: RepositorioPatoteca,
  datos: DatosDeTareaDiaria,
  ahora: InstanteISO = new Date().toISOString(),
): Promise<TareaDiaria> {
  const limpios = validar(datos);
  const existentes = await repo.tareasDiarias.listar();
  const ultimo = Math.max(0, ...existentes.map((t) => t.orden));

  return repo.tareasDiarias.crear({
    ...limpios,
    activa: true,
    // Al final de la lista: lo nuevo no desordena lo que ya estaba.
    orden: ultimo + 1,
    creadaEn: ahora,
  });
}

export async function editarTareaDiaria(
  repo: RepositorioPatoteca,
  id: ID,
  datos: DatosDeTareaDiaria,
): Promise<TareaDiaria> {
  const limpios = validar(datos);
  const tarea = await repo.tareasDiarias.obtener(id);
  if (!tarea) throw new TareaRechazada("Esa tarea ya no existe.");
  return repo.tareasDiarias.actualizar(id, limpios);
}

/**
 * La saca de la lista sin borrarla.
 *
 * Borrarla se llevaría lo que el equipo ya marcó de ella, y "quién lavó el
 * patio el martes" dejaría de tener respuesta. Archivada no aparece más en
 * el día de nadie y se puede volver a activar.
 */
export async function archivarTareaDiaria(
  repo: RepositorioPatoteca,
  id: ID,
  activa = false,
): Promise<TareaDiaria> {
  const tarea = await repo.tareasDiarias.obtener(id);
  if (!tarea) throw new TareaRechazada("Esa tarea ya no existe.");
  return repo.tareasDiarias.actualizar(id, { activa });
}

/**
 * Carga las tareas sugeridas que todavía no están.
 *
 * Compara por nombre, así que se puede tocar dos veces sin duplicar, y no
 * pisa una que Administración ya ajustó: lo que la casa escribió manda
 * sobre la sugerencia.
 */
export async function cargarTareasSugeridas(
  repo: RepositorioPatoteca,
  ahora: InstanteISO = new Date().toISOString(),
): Promise<TareaDiaria[]> {
  const existentes = await repo.tareasDiarias.listar();
  const yaEstan = new Set(existentes.map((t) => t.titulo.trim().toLowerCase()));
  let orden = Math.max(0, ...existentes.map((t) => t.orden));

  const creadas: TareaDiaria[] = [];
  for (const sugerida of NEGOCIO.tareasDiarias.sugeridas) {
    if (yaEstan.has(sugerida.titulo.toLowerCase())) continue;
    orden += 1;
    creadas.push(
      await repo.tareasDiarias.crear({
        titulo: sugerida.titulo,
        instrucciones:
          "instrucciones" in sugerida ? sugerida.instrucciones : undefined,
        diasDeLaSemana: [...sugerida.diasDeLaSemana],
        horasRecomendadas: [...sugerida.horasRecomendadas],
        cadaSemanas: sugerida.cadaSemanas,
        desde: fechaISO(ahora),
        activa: true,
        orden,
        creadaEn: ahora,
      }),
    );
  }
  return creadas;
}
