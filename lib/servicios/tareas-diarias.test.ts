import { beforeEach, describe, expect, it } from "vitest";
import type { DatosPatoteca } from "@/lib/data/seed";
import { NEGOCIO } from "@/lib/config/negocio";
import { crearAlmacenMemoria } from "@/lib/repo/almacen";
import { CLAVE_ALMACEN, crearRepositorioLocal } from "@/lib/repo/local";
import type { RepositorioPatoteca } from "@/lib/repo/tipos";
import { instanteEnHora } from "@/lib/utils/fecha";
import {
  archivarTareaDiaria,
  cargarTareasDelDia,
  cargarTareasSugeridas,
  crearTareaDiaria,
  editarTareaDiaria,
  listarTareasDiarias,
  marcarTarea,
  TareaRechazada,
} from "./tareas-diarias";

// El 16 de diciembre de 2026 es miércoles.
const HOY = "2026-12-16";
const en = (hora: string, dia = HOY) => instanteEnHora(dia, hora);

let repo: RepositorioPatoteca;

beforeEach(() => {
  const almacen = crearAlmacenMemoria();
  almacen.escribir(CLAVE_ALMACEN, {
    hoy: HOY,
    clientes: [],
    perros: [],
  } as unknown as DatosPatoteca);
  repo = crearRepositorioLocal({ almacen });
});

const AGUAS = {
  titulo: "Cambiar las aguas",
  diasDeLaSemana: [0, 1, 2, 3, 4, 5, 6],
  horasRecomendadas: ["14:00", "09:00"],
  cadaSemanas: 1,
  desde: "2026-12-14",
};

describe("lo que arma Administración", () => {
  it("crea la tarea limpia y al final de la lista", async () => {
    const primera = await crearTareaDiaria(repo, AGUAS, en("08:00"));
    const segunda = await crearTareaDiaria(
      repo,
      { ...AGUAS, titulo: "Desayuno" },
      en("08:01"),
    );

    expect(primera.horasRecomendadas).toEqual(["09:00", "14:00"]);
    expect(primera.activa).toBe(true);
    expect(segunda.orden).toBeGreaterThan(primera.orden);
  });

  it("no guarda una tarea sin nombre o sin días, y dice por qué", async () => {
    await expect(
      crearTareaDiaria(repo, { ...AGUAS, titulo: " ", diasDeLaSemana: [] }),
    ).rejects.toThrow(/nombre.*día/);
    expect(await repo.tareasDiarias.listar()).toEqual([]);
  });

  it("editar cambia cuándo toca sin tocar lo demás", async () => {
    const tarea = await crearTareaDiaria(repo, AGUAS, en("08:00"));
    const editada = await editarTareaDiaria(repo, tarea.id, {
      ...AGUAS,
      diasDeLaSemana: [5],
      cadaSemanas: 2,
    });

    expect(editada.diasDeLaSemana).toEqual([5]);
    expect(editada.cadaSemanas).toBe(2);
    expect(editada.orden).toBe(tarea.orden);
    expect(editada.creadaEn).toBe(tarea.creadaEn);
  });

  it("archivar la saca del día sin borrar lo que ya se marcó", async () => {
    const tarea = await crearTareaDiaria(repo, AGUAS, en("08:00"));
    await marcarTarea(repo, {
      tareaId: tarea.id,
      fecha: HOY,
      hora: "09:00",
      hecha: true,
      autorStaff: "Flo",
      ahora: en("09:05"),
    });

    await archivarTareaDiaria(repo, tarea.id);

    expect((await cargarTareasDelDia(repo, HOY, en("10:00"))).tareas).toEqual([]);
    expect(await repo.registrosDeTareasDiarias.listar()).toHaveLength(1);

    await archivarTareaDiaria(repo, tarea.id, true);
    expect(
      (await cargarTareasDelDia(repo, HOY, en("10:00"))).resumen.hechas,
    ).toBe(1);
  });

  it("lista las activas primero", async () => {
    const a = await crearTareaDiaria(repo, AGUAS, en("08:00"));
    await crearTareaDiaria(repo, { ...AGUAS, titulo: "Desayuno" }, en("08:01"));
    await archivarTareaDiaria(repo, a.id);

    const lista = await listarTareasDiarias(repo);
    expect(lista.map((t) => t.titulo)).toEqual(["Desayuno", "Cambiar las aguas"]);
  });
});

describe("las sugeridas", () => {
  it("carga el punto de partida completo", async () => {
    const creadas = await cargarTareasSugeridas(repo, en("08:00"));
    expect(creadas).toHaveLength(NEGOCIO.tareasDiarias.sugeridas.length);
    expect(creadas.every((t) => t.desde === HOY && t.activa)).toBe(true);
  });

  it("tocar dos veces no duplica", async () => {
    await cargarTareasSugeridas(repo, en("08:00"));
    expect(await cargarTareasSugeridas(repo, en("08:05"))).toEqual([]);
  });

  it("no pisa una que la casa ya ajustó", async () => {
    await crearTareaDiaria(
      repo,
      { ...AGUAS, titulo: "desayuno", horasRecomendadas: ["07:30"] },
      en("08:00"),
    );
    await cargarTareasSugeridas(repo, en("08:05"));

    const desayunos = (await repo.tareasDiarias.listar()).filter(
      (t) => t.titulo.toLowerCase() === "desayuno",
    );
    expect(desayunos).toHaveLength(1);
    expect(desayunos[0].horasRecomendadas).toEqual(["07:30"]);
  });

  it("todas las sugeridas son tareas bien armadas", async () => {
    // Si alguien edita NEGOCIO y deja una hora mal escrita, cae acá y no
    // el día que Administración toca el botón.
    const creadas = await cargarTareasSugeridas(repo, en("08:00"));
    for (const tarea of creadas) {
      await expect(
        editarTareaDiaria(repo, tarea.id, tarea),
      ).resolves.toBeDefined();
    }
  });
});

describe("el día del cuidador", () => {
  let tareaId: string;

  beforeEach(async () => {
    tareaId = (await crearTareaDiaria(repo, AGUAS, en("07:00"))).id;
  });

  const marca = (hecha: boolean, autorStaff = "Flo", ahora = en("09:05")) =>
    marcarTarea(repo, {
      tareaId,
      fecha: HOY,
      hora: "09:00",
      hecha,
      autorStaff,
      autorId: `id-${autorStaff}`,
      ahora,
    });

  it("muestra lo de hoy, por hora, con lo que falta", async () => {
    const dia = await cargarTareasDelDia(repo, HOY, en("08:00"));
    expect(dia.tareas.map((t) => t.hora)).toEqual(["09:00", "14:00"]);
    expect(dia.resumen).toMatchObject({ total: 2, hechas: 0 });
    expect(dia.resumen.siguiente?.hora).toBe("09:00");
  });

  it("marcar deja dicho quién y cuándo", async () => {
    await marca(true);
    const dia = await cargarTareasDelDia(repo, HOY, en("10:00"));
    expect(dia.tareas[0].estado).toBe("hecha");
    expect(dia.tareas[0].registro).toMatchObject({
      autorStaff: "Flo",
      autorId: "id-Flo",
      marcadoEn: en("09:05"),
    });
    expect(dia.resumen.siguiente?.hora).toBe("14:00");
  });

  it("desmarcar la devuelve a pendiente sin dejar dos registros", async () => {
    await marca(true);
    await marca(false, "José", en("09:20"));

    const registros = await repo.registrosDeTareasDiarias.listar();
    expect(registros).toHaveLength(1);
    expect(registros[0]).toMatchObject({ estado: "pendiente", autorStaff: "José" });

    const dia = await cargarTareasDelDia(repo, HOY, en("10:00"));
    expect(dia.tareas[0].estado).toBe("pendiente");
  });

  it("volver a marcarla la firma el último que la tocó", async () => {
    await marca(true);
    await marca(false, "José", en("09:20"));
    await marca(true, "José", en("09:40"));

    const dia = await cargarTareasDelDia(repo, HOY, en("10:00"));
    expect(dia.tareas[0].registro?.autorStaff).toBe("José");
    expect(await repo.registrosDeTareasDiarias.listar()).toHaveLength(1);
  });

  it("cada hora se marca por separado", async () => {
    await marca(true);
    const dia = await cargarTareasDelDia(repo, HOY, en("15:00"));
    expect(dia.tareas.map((t) => t.estado)).toEqual(["hecha", "pendiente"]);
  });

  it("no deja marcar una hora que la tarea no tiene", async () => {
    await expect(
      marcarTarea(repo, {
        tareaId,
        fecha: HOY,
        hora: "11:00",
        hecha: true,
        autorStaff: "Flo",
        ahora: en("11:00"),
      }),
    ).rejects.toThrow(TareaRechazada);
  });

  it("no deja marcar un día que todavía no llega", async () => {
    await expect(
      marcarTarea(repo, {
        tareaId,
        fecha: "2026-12-17",
        hora: "09:00",
        hecha: true,
        autorStaff: "Flo",
        ahora: en("21:00"),
      }),
    ).rejects.toThrow(/Todavía no llega/);
  });

  it("no deja marcar una tarea un día que no le toca", async () => {
    const patio = await crearTareaDiaria(
      repo,
      { ...AGUAS, titulo: "Lavar el patio", diasDeLaSemana: [2] },
      en("07:00"),
    );
    await expect(
      marcarTarea(repo, {
        tareaId: patio.id,
        fecha: HOY,
        hora: "09:00",
        hecha: true,
        autorStaff: "Flo",
        ahora: en("09:00"),
      }),
    ).rejects.toThrow(/no toca ese día/);
  });
});
