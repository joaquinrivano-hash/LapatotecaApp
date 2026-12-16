import { beforeEach, describe, expect, it } from "vitest";

import type { DatosPatoteca } from "@/lib/data/seed";
import { crearAlmacenMemoria } from "@/lib/repo/almacen";
import { CLAVE_ALMACEN, crearRepositorioLocal } from "@/lib/repo/local";
import type { RepositorioPatoteca } from "@/lib/repo/tipos";
import {
  aprobarSinDiaDePrueba,
  diaDePruebaParaElDueno,
  diasDePruebaPorEvaluar,
  diasDePruebaQueVienen,
  esperandoSuPrimeraReserva,
  inscritosSinDiaDePrueba,
  marcarQueNoLlegoAlDiaDePrueba,
  previaDeAprobarSinDiaDePrueba,
  reciénAprobados,
  resolverDiaDePrueba,
} from "@/lib/servicios/evaluacion";
import { instanteEnHora } from "@/lib/utils/fecha";
import type { Cliente, EstadiaJardin, Pago, Perro } from "@/lib/types";

const HOY = "2026-10-22";
let repo: RepositorioPatoteca;

const CLIENTE: Cliente = {
  id: "cli-1",
  nombre: "Camila",
  apellido: "Rojas",
  email: "camila@correo.cl",
  telefono: "+56987654321",
  comuna: "Providencia",
  creadoEn: "2026-10-01T12:00:00.000Z",
};

const perro = (extra: Partial<Perro> = {}): Perro => ({
  id: "perro-1",
  clienteId: "cli-1",
  nombre: "Trufa",
  raza: "Quiltro",
  pesoKg: 9,
  sexo: "hembra",
  esterilizado: true,
  vacunas: [],
  diaDePrueba: { estado: "agendado", fecha: "2026-10-20" },
  creadoEn: "2026-10-01T12:00:00.000Z",
  ...extra,
});

const estadia = (fecha: string, extra: Partial<EstadiaJardin> = {}): EstadiaJardin => ({
  id: "est-1",
  clienteId: "cli-1",
  perroId: "perro-1",
  fecha,
  inicioProgramado: instanteEnHora(fecha, "09:00"),
  finProgramado: instanteEnHora(fecha, "15:00"),
  origen: "dia_de_prueba",
  estado: "finalizada",
  creadaEn: "2026-10-01T12:00:00.000Z",
  ...extra,
});

function montar(datos: Partial<DatosPatoteca> = {}) {
  const almacen = crearAlmacenMemoria();
  almacen.escribir(CLAVE_ALMACEN, {
    hoy: HOY,
    clientes: [CLIENTE],
    perros: [],
    ...datos,
  } as unknown as DatosPatoteca);
  repo = crearRepositorioLocal({ almacen });
}

describe("diaDePruebaParaElDueno", () => {
  // HOY es jueves 22 de octubre.
  const agendado = (fecha: string) =>
    perro({ diaDePrueba: { estado: "agendado", fecha } });

  it("antes de la visita, el día, la hora y la invitación", () => {
    const texto = diaDePruebaParaElDueno(
      agendado("2026-10-24"),
      estadia("2026-10-24", { estado: "esperada" }),
      HOY,
    );
    expect(texto).toBe(
      "Día de prueba el próximo sábado 24 de octubre a las 09:00. ¡Te esperamos!",
    );
  });

  it("el mismo día, mientras no llega, sigue esperándolo", () => {
    const texto = diaDePruebaParaElDueno(
      agendado(HOY),
      estadia(HOY, { estado: "esperada" }),
      HOY,
    );
    expect(texto).toMatch(/^Día de prueba hoy .* ¡Te esperamos!$/);
  });

  it("con el perro en la casa, dice que está acá", () => {
    const texto = diaDePruebaParaElDueno(
      agendado(HOY),
      estadia(HOY, { estado: "presente", inicioReal: instanteEnHora(HOY, "09:10") }),
      HOY,
    );
    expect(texto).toBe("Trufa está con nosotros en su día de prueba.");
  });

  it("con la salida marcada, ya no lo invita a venir", () => {
    const texto = diaDePruebaParaElDueno(agendado(HOY), estadia(HOY), HOY);
    expect(texto).toBe(
      "Su día de prueba fue hoy. Te contamos cómo le fue apenas lo revisemos.",
    );
  });

  it("un día que ya pasó dice que fue, aunque nadie haya marcado nada", () => {
    for (const estado of ["finalizada", "esperada", "presente"] as const) {
      const texto = diaDePruebaParaElDueno(
        agendado("2026-10-20"),
        estadia("2026-10-20", { estado }),
        HOY,
      );
      expect(texto).toBe(
        "Su día de prueba fue el martes 20 de octubre. Te contamos cómo le fue apenas lo revisemos.",
      );
    }
  });

  it("el día lo dice la jornada, no la ficha", () => {
    // Lo reprogramaron y la ficha quedó con la fecha vieja.
    const texto = diaDePruebaParaElDueno(
      agendado("2026-10-20"),
      estadia("2026-10-27", { estado: "esperada" }),
      HOY,
    );
    expect(texto).toMatch(/^Día de prueba el próximo martes 27 de octubre/);
  });

  it("sin día de prueba agendado no dice nada", () => {
    expect(
      diaDePruebaParaElDueno(perro({ diaDePrueba: { estado: "aprobado" } }), null, HOY),
    ).toBeNull();
    expect(
      diaDePruebaParaElDueno(perro({ diaDePrueba: { estado: "pendiente" } }), null, HOY),
    ).toBeNull();
  });
});

describe("diasDePruebaPorEvaluar", () => {
  it("trae el que ya pasó y sigue agendado", async () => {
    montar({ perros: [perro()], estadiasJardin: [estadia("2026-10-20")] });
    const cola = await diasDePruebaPorEvaluar(repo, HOY);
    expect(cola).toHaveLength(1);
    expect(cola[0].perro.nombre).toBe("Trufa");
    expect(cola[0].cliente?.nombre).toBe("Camila");
    expect(cola[0].diasEsperando).toBe(2);
  });

  // Un día de prueba del jueves no se evalúa el martes.
  it("no trae los que todavía no ocurren", async () => {
    montar({
      perros: [perro({ diaDePrueba: { estado: "agendado", fecha: "2026-10-30" } })],
      estadiasJardin: [estadia("2026-10-30")],
    });
    await expect(diasDePruebaPorEvaluar(repo, HOY)).resolves.toEqual([]);
  });

  it("el de hoy sí entra: la jornada ya se vivió", async () => {
    montar({
      perros: [perro({ diaDePrueba: { estado: "agendado", fecha: HOY } })],
      estadiasJardin: [estadia(HOY)],
    });
    const cola = await diasDePruebaPorEvaluar(repo, HOY);
    expect(cola).toHaveLength(1);
    expect(cola[0].diasEsperando).toBe(0);
  });

  it("deja fuera los ya resueltos", async () => {
    montar({
      perros: [
        perro({ id: "p-ok", diaDePrueba: { estado: "aprobado", fecha: "2026-10-20" } }),
        perro({ id: "p-no", diaDePrueba: { estado: "rechazado", fecha: "2026-10-20" } }),
        perro({ id: "p-nuevo", diaDePrueba: { estado: "pendiente" } }),
      ],
    });
    await expect(diasDePruebaPorEvaluar(repo, HOY)).resolves.toEqual([]);
  });

  // Lo que se añeja es lo que se termina no decidiendo.
  it("ordena por el que lleva más tiempo esperando", async () => {
    montar({
      perros: [
        perro({ id: "p-reciente", diaDePrueba: { estado: "agendado", fecha: "2026-10-21" } }),
        perro({ id: "p-viejo", diaDePrueba: { estado: "agendado", fecha: "2026-10-10" } }),
      ],
    });
    const cola = await diasDePruebaPorEvaluar(repo, HOY);
    expect(cola.map((x) => x.perro.id)).toEqual(["p-viejo", "p-reciente"]);
  });

  // Si lo reprogramaron, la jornada es la que quedó.
  it("la fecha de la jornada manda sobre la de la ficha", async () => {
    montar({
      perros: [perro({ diaDePrueba: { estado: "agendado", fecha: "2026-10-10" } })],
      estadiasJardin: [estadia("2026-10-21")],
    });
    const [x] = await diasDePruebaPorEvaluar(repo, HOY);
    expect(x.fecha).toBe("2026-10-21");
    expect(x.diasEsperando).toBe(1);
  });

  it("sin fecha en ninguna parte no se puede decir que pasó", async () => {
    montar({ perros: [perro({ diaDePrueba: { estado: "agendado" } })] });
    await expect(diasDePruebaPorEvaluar(repo, HOY)).resolves.toEqual([]);
  });

  /* Se vio revisando el flujo el 11-11: a las ocho de la mañana la cola ya
     ofrecía aprobar a un perro que llegaba a las diez. */
  describe("mira si el perro vino, no solo la fecha", () => {
    const deHoy = { diaDePrueba: { estado: "agendado" as const, fecha: HOY } };

    it("el de hoy que todavía no llega no se evalúa", async () => {
      montar({
        perros: [perro(deHoy)],
        estadiasJardin: [estadia(HOY, { estado: "esperada" })],
      });
      await expect(diasDePruebaPorEvaluar(repo, HOY)).resolves.toEqual([]);
    });

    it("el que está en la casa tampoco: falta que se vaya", async () => {
      montar({
        perros: [perro(deHoy)],
        estadiasJardin: [estadia(HOY, { estado: "presente" })],
      });
      await expect(diasDePruebaPorEvaluar(repo, HOY)).resolves.toEqual([]);
    });

    it("apenas el equipo marca la salida, entra", async () => {
      montar({
        perros: [perro(deHoy)],
        estadiasJardin: [estadia(HOY, { estado: "finalizada" })],
      });
      const [x] = await diasDePruebaPorEvaluar(repo, HOY);
      expect(x.situacion).toBe("vino");
    });

    // Si nadie marcó nada, alguien tiene que cerrarlo: no puede desaparecer.
    it("uno que ya pasó sin llegada marcada se muestra, y dice que no se marcó", async () => {
      montar({
        perros: [perro()],
        estadiasJardin: [estadia("2026-10-20", { estado: "esperada" })],
      });
      const [x] = await diasDePruebaPorEvaluar(repo, HOY);
      expect(x.situacion).toBe("sin_marcar");
    });

    it("uno que ya pasó con llegada y sin salida vino igual", async () => {
      montar({
        perros: [perro()],
        estadiasJardin: [estadia("2026-10-20", { estado: "presente" })],
      });
      const [x] = await diasDePruebaPorEvaluar(repo, HOY);
      expect(x.situacion).toBe("sin_salida");
    });

    it("sin jornada queda la fecha de la ficha, y lo dice", async () => {
      montar({ perros: [perro()] });
      const [x] = await diasDePruebaPorEvaluar(repo, HOY);
      expect(x.situacion).toBe("sin_registro");
      expect(x.estadia).toBeNull();
    });
  });

  /* El otro del 11-11: canceló el día 10 y agendó para el 29. El 22 salía
     "por evaluar", con la fecha de un día al que nunca vino. */
  describe("toma la jornada que vale, no la primera que encuentra", () => {
    it("una cancelada no se evalúa aunque ya haya pasado", async () => {
      montar({
        perros: [perro({ diaDePrueba: { estado: "agendado", fecha: "2026-10-29" } })],
        estadiasJardin: [
          estadia("2026-10-10", { id: "vieja", estado: "cancelada" }),
          estadia("2026-10-29", { id: "nueva", estado: "esperada" }),
        ],
      });
      await expect(diasDePruebaPorEvaluar(repo, HOY)).resolves.toEqual([]);
      const [viene] = await diasDePruebaQueVienen(repo, HOY);
      expect(viene.estadia.id).toBe("nueva");
    });

    it("si después de cancelar vino otro día, se evalúa ESE día", async () => {
      montar({
        perros: [perro({ diaDePrueba: { estado: "agendado", fecha: "2026-10-21" } })],
        estadiasJardin: [
          estadia("2026-10-10", { id: "vieja", estado: "cancelada" }),
          estadia("2026-10-21", { id: "nueva" }),
        ],
      });
      const [x] = await diasDePruebaPorEvaluar(repo, HOY);
      expect(x.estadia?.id).toBe("nueva");
      expect(x.fecha).toBe("2026-10-21");
    });

    it("el que no llegó y volvió a agendar espera su día nuevo", async () => {
      montar({
        perros: [perro({ diaDePrueba: { estado: "agendado", fecha: "2026-10-29" } })],
        estadiasJardin: [
          estadia("2026-10-10", { id: "vieja", estado: "no_show" }),
          estadia("2026-10-29", { id: "nueva", estado: "esperada" }),
        ],
      });
      await expect(diasDePruebaPorEvaluar(repo, HOY)).resolves.toEqual([]);
    });
  });
});

describe("resolverDiaDePrueba", () => {
  beforeEach(() => montar({ perros: [perro()], estadiasJardin: [estadia("2026-10-20")] }));

  it("aprobar deja al perro listo para reservar", async () => {
    const p = await resolverDiaDePrueba(repo, "perro-1", "aprobado");
    expect(p.diaDePrueba.estado).toBe("aprobado");
    await expect(diasDePruebaPorEvaluar(repo, HOY)).resolves.toEqual([]);
  });

  it("rechazar guarda el motivo", async () => {
    const p = await resolverDiaDePrueba(
      repo, "perro-1", "rechazado", "  Se puso brusco con los chicos  ",
    );
    expect(p.diaDePrueba.estado).toBe("rechazado");
    expect(p.diaDePrueba.nota).toBe("Se puso brusco con los chicos");
  });

  // "Le costó la primera hora pero después jugó bien" es justo lo que el
  // equipo quiere leer el día que llegue.
  it("también guarda la nota al aprobar", async () => {
    const p = await resolverDiaDePrueba(repo, "perro-1", "aprobado", "Le costó la mañana");
    expect(p.diaDePrueba.nota).toBe("Le costó la mañana");
  });

  it("sin nota no borra la que había", async () => {
    montar({ perros: [perro({ diaDePrueba: { estado: "agendado", fecha: "2026-10-20", nota: "vino con su manta" } })] });
    const p = await resolverDiaDePrueba(repo, "perro-1", "aprobado", "   ");
    expect(p.diaDePrueba.nota).toBe("vino con su manta");
  });

  // Aprobar dos veces sería reabrir algo ya decidido sin dejar rastro.
  it("no se resuelve dos veces", async () => {
    await resolverDiaDePrueba(repo, "perro-1", "aprobado");
    await expect(
      resolverDiaDePrueba(repo, "perro-1", "rechazado"),
    ).rejects.toThrow(/está aprobado/);
  });

  it("tampoco se resuelve uno que nunca se agendó", async () => {
    montar({ perros: [perro({ diaDePrueba: { estado: "pendiente" } })] });
    await expect(
      resolverDiaDePrueba(repo, "perro-1", "aprobado"),
    ).rejects.toThrow(/está pendiente/);
  });

  /* La regla la cuida el servicio y no la tarjeta: la ficha del cliente
     también llega acá. */
  it("no se adelanta a la visita", async () => {
    montar({
      perros: [perro({ diaDePrueba: { estado: "agendado", fecha: "2026-10-29" } })],
      estadiasJardin: [estadia("2026-10-29", { estado: "esperada" })],
    });
    await expect(
      resolverDiaDePrueba(repo, "perro-1", "aprobado", undefined, `${HOY}T15:00:00.000Z`),
    ).rejects.toThrow(/todavía no viene/);
  });

  it("ni se da con el perro adentro", async () => {
    montar({
      perros: [perro({ diaDePrueba: { estado: "agendado", fecha: HOY } })],
      estadiasJardin: [estadia(HOY, { estado: "presente" })],
    });
    await expect(
      resolverDiaDePrueba(repo, "perro-1", "aprobado", undefined, `${HOY}T15:00:00.000Z`),
    ).rejects.toThrow(/está en la casa/);
  });

  it("sí se da cuando ya se fue, el mismo día", async () => {
    montar({
      perros: [perro({ diaDePrueba: { estado: "agendado", fecha: HOY } })],
      estadiasJardin: [estadia(HOY, { estado: "finalizada" })],
    });
    const p = await resolverDiaDePrueba(repo, "perro-1", "aprobado", undefined, `${HOY}T22:00:00.000Z`);
    expect(p.diaDePrueba.estado).toBe("aprobado");
  });

  // Vino y nadie lo marcó: el veredicto no puede quedar trancado por eso.
  it("y también si el día pasó sin que nadie marcara la llegada", async () => {
    montar({
      perros: [perro()],
      estadiasJardin: [estadia("2026-10-20", { estado: "esperada" })],
    });
    const p = await resolverDiaDePrueba(repo, "perro-1", "aprobado", undefined, `${HOY}T15:00:00.000Z`);
    expect(p.diaDePrueba.estado).toBe("aprobado");
  });

  it("falla claro si el perro ya no está", async () => {
    await expect(
      resolverDiaDePrueba(repo, "perro-999", "aprobado"),
    ).rejects.toThrow(/ya no está/);
  });
});

describe("marcarQueNoLlegoAlDiaDePrueba", () => {
  const AHORA = `${HOY}T15:00:00.000Z`;
  const cobro: Pago = {
    id: "pago-1",
    clienteId: "cli-1",
    concepto: "dia_de_prueba",
    referenciaId: "est-1",
    monto: 10_000,
    estado: "pendiente",
    emitidoEn: "2026-10-15T12:00:00.000Z",
  } as Pago;

  it("la jornada queda como no presentada y el perro puede agendar otra", async () => {
    montar({
      perros: [perro()],
      estadiasJardin: [estadia("2026-10-20", { estado: "esperada" })],
    });
    const p = await marcarQueNoLlegoAlDiaDePrueba(repo, "perro-1", AHORA);

    expect(p.diaDePrueba.estado).toBe("pendiente");
    expect(p.diaDePrueba.nota).toMatch(/No llegó/);
    expect((await repo.estadiasJardin.obtener("est-1"))?.estado).toBe("no_show");
    await expect(diasDePruebaPorEvaluar(repo, HOY)).resolves.toEqual([]);
    expect((await inscritosSinDiaDePrueba(repo, HOY)).map((x) => x.perro.id)).toEqual(["perro-1"]);
  });

  // El día se reservó y el cupo se perdió: perdonarlo es decisión de Pagos.
  it("no toca el cobro", async () => {
    montar({
      perros: [perro()],
      estadiasJardin: [estadia("2026-10-20", { estado: "esperada" })],
      pagos: [cobro],
    });
    await marcarQueNoLlegoAlDiaDePrueba(repo, "perro-1", AHORA);
    const [despues] = await repo.pagos.porCliente("cli-1");
    expect(despues).toMatchObject({ monto: 10_000, estado: "pendiente" });
  });

  it("uno con la llegada marcada vino: no se puede decir que no llegó", async () => {
    montar({
      perros: [perro()],
      estadiasJardin: [estadia("2026-10-20", { estado: "finalizada" })],
    });
    await expect(marcarQueNoLlegoAlDiaDePrueba(repo, "perro-1", AHORA)).rejects.toThrow(/vino/);
    montar({
      perros: [perro()],
      estadiasJardin: [estadia("2026-10-20", { estado: "presente" })],
    });
    await expect(marcarQueNoLlegoAlDiaDePrueba(repo, "perro-1", AHORA)).rejects.toThrow(/vino/);
  });

  it("uno de hoy todavía puede llegar", async () => {
    montar({
      perros: [perro({ diaDePrueba: { estado: "agendado", fecha: HOY } })],
      estadiasJardin: [estadia(HOY, { estado: "esperada" })],
    });
    await expect(marcarQueNoLlegoAlDiaDePrueba(repo, "perro-1", AHORA)).rejects.toThrow(/todavía no termina/);
  });

  // Si la segunda escritura falló, el mismo botón termina lo que faltó.
  it("repetirlo a medias termina lo que faltó", async () => {
    montar({
      perros: [perro()],
      estadiasJardin: [estadia("2026-10-20", { estado: "no_show" })],
    });
    expect((await diasDePruebaPorEvaluar(repo, HOY))[0].situacion).toBe("sin_marcar");
    const p = await marcarQueNoLlegoAlDiaDePrueba(repo, "perro-1", AHORA);
    expect(p.diaDePrueba.estado).toBe("pendiente");
  });

  it("no aplica a uno que no espera veredicto", async () => {
    montar({ perros: [perro({ diaDePrueba: { estado: "aprobado", fecha: "2026-10-20" } })] });
    await expect(marcarQueNoLlegoAlDiaDePrueba(repo, "perro-1", AHORA)).rejects.toThrow(/aprobado/);
  });
});

describe("esperandoSuPrimeraReserva", () => {
  const aprobado = perro({ diaDePrueba: { estado: "aprobado", fecha: "2026-10-20" } });

  // Lo único que cambió en su pantalla al aprobarlo fue que DESAPARECIÓ un
  // aviso, y la ausencia de una advertencia no se nota.
  it("sí, apenas lo aprueban", () => {
    expect(esperandoSuPrimeraReserva(aprobado, [], [])).toBe(true);
  });

  it("el día de prueba mismo no cuenta como reserva", () => {
    expect(
      esperandoSuPrimeraReserva(aprobado, [estadia("2026-10-20")], []),
    ).toBe(true);
  });

  it("no, si ya reservó un día de jardín", () => {
    expect(
      esperandoSuPrimeraReserva(
        aprobado,
        [estadia("2026-10-28", { id: "est-2", origen: "dia_suelto" })],
        [],
      ),
    ).toBe(false);
  });

  it("no, si ya reservó hotel", () => {
    expect(esperandoSuPrimeraReserva(aprobado, [], [{ perroId: "perro-1" }])).toBe(
      false,
    );
  });

  it("no, mientras no esté aprobado", () => {
    for (const estado of ["pendiente", "agendado", "rechazado"] as const) {
      expect(
        esperandoSuPrimeraReserva(perro({ diaDePrueba: { estado } }), [], []),
      ).toBe(false);
    }
  });

  // Un hermano que ya reservó no habla por él: el aviso es por perro.
  it("la reserva de OTRO perro no lo apaga", () => {
    expect(
      esperandoSuPrimeraReserva(aprobado, [], [{ perroId: "otro-perro" }]),
    ).toBe(true);
  });
});

describe("reciénAprobados", () => {
  it("trae solo a los que quedaron habilitados y no han reservado", async () => {
    montar({
      perros: [
        perro({ id: "p-listo", diaDePrueba: { estado: "aprobado", fecha: "2026-10-20" } }),
        perro({ id: "p-esperando", diaDePrueba: { estado: "agendado", fecha: "2026-10-20" } }),
      ],
    });
    const listos = await reciénAprobados(repo, "cli-1");
    expect(listos.map((p) => p.id)).toEqual(["p-listo"]);
  });

  it("se apaga solo cuando reserva", async () => {
    montar({
      perros: [perro({ diaDePrueba: { estado: "aprobado", fecha: "2026-10-20" } })],
      estadiasJardin: [estadia("2026-10-28", { id: "est-2", origen: "dia_suelto" })],
    });
    await expect(reciénAprobados(repo, "cli-1")).resolves.toEqual([]);
  });
});

describe("diasDePruebaQueVienen", () => {
  it("muestra el día de prueba agendado a futuro", async () => {
    montar({
      perros: [perro({ diaDePrueba: { estado: "agendado", fecha: "2026-10-29" } })],
      estadiasJardin: [estadia("2026-10-29", { estado: "esperada" })],
    });

    const [x] = await diasDePruebaQueVienen(repo, HOY);
    expect(x.perro.nombre).toBe("Trufa");
    expect(x.fecha).toBe("2026-10-29");
    expect(x.diasParaQueLlegue).toBe(7);
    expect(x.cliente?.nombre).toBe("Camila");
  });

  it("el de hoy todavía cuenta como que viene", async () => {
    montar({
      perros: [perro({ diaDePrueba: { estado: "agendado", fecha: HOY } })],
      estadiasJardin: [estadia(HOY, { estado: "esperada" })],
    });

    const [x] = await diasDePruebaQueVienen(repo, HOY);
    expect(x.diasParaQueLlegue).toBe(0);
  });

  it("el que ya pasó no viene: lo toma la cola de veredictos", async () => {
    montar({
      perros: [perro()],
      estadiasJardin: [estadia("2026-10-20")],
    });

    await expect(diasDePruebaQueVienen(repo, HOY)).resolves.toEqual([]);
    expect(await diasDePruebaPorEvaluar(repo, HOY)).toHaveLength(1);
  });

  it("una cancelada no viene", async () => {
    montar({
      perros: [perro({ diaDePrueba: { estado: "agendado", fecha: "2026-10-29" } })],
      estadiasJardin: [estadia("2026-10-29", { estado: "cancelada" })],
    });

    await expect(diasDePruebaQueVienen(repo, HOY)).resolves.toEqual([]);
  });

  it("manda la fecha de la estadía, no la de la ficha: reprogramar la mueve", async () => {
    montar({
      // La ficha quedó con la fecha vieja y la jornada se movió al 29.
      perros: [perro({ diaDePrueba: { estado: "agendado", fecha: "2026-10-24" } })],
      estadiasJardin: [estadia("2026-10-29", { estado: "esperada" })],
    });

    const [x] = await diasDePruebaQueVienen(repo, HOY);
    expect(x.fecha).toBe("2026-10-29");
  });

  it("un día suelto normal no es un día de prueba", async () => {
    montar({
      perros: [perro({ diaDePrueba: { estado: "agendado", fecha: "2026-10-29" } })],
      estadiasJardin: [
        estadia("2026-10-29", { estado: "esperada", origen: "dia_suelto" }),
      ],
    });

    await expect(diasDePruebaQueVienen(repo, HOY)).resolves.toEqual([]);
  });

  it("salen ordenados por el que llega primero", async () => {
    montar({
      perros: [
        perro({ id: "perro-1", nombre: "Trufa" }),
        perro({ id: "perro-2", nombre: "Mota" }),
      ],
      estadiasJardin: [
        estadia("2026-10-30", { id: "e1", perroId: "perro-1", estado: "esperada" }),
        estadia("2026-10-25", { id: "e2", perroId: "perro-2", estado: "esperada" }),
      ],
    });

    const cola = await diasDePruebaQueVienen(repo, HOY);
    expect(cola.map((x) => x.perro.nombre)).toEqual(["Mota", "Trufa"]);
  });
});

describe("aprobarSinDiaDePrueba", () => {
  const AHORA = "2026-10-22T15:00:00.000Z";

  const cobro = (extra: Partial<Pago> = {}): Pago => ({
    id: "pago-1",
    clienteId: "cli-1",
    concepto: "dia_de_prueba",
    referenciaId: "est-1",
    monto: 10000,
    estado: "pendiente",
    emitidoEn: "2026-10-20T12:00:00.000Z",
    venceEn: "2026-10-21",
    ...extra,
  });

  it("aprueba sin que venga y lo deja marcado como cliente de antes", async () => {
    montar({ perros: [perro({ diaDePrueba: { estado: "pendiente" } })] });

    const { perro: aprobado, estadia, aDevolver } = await aprobarSinDiaDePrueba(
      repo,
      "perro-1",
      AHORA,
    );

    expect(aprobado.diaDePrueba).toMatchObject({
      estado: "aprobado",
      fecha: "2026-10-22",
      yaEraCliente: true,
    });
    expect(estadia).toBeNull();
    expect(aDevolver).toBe(0);
  });

  it("si alcanzó a agendar, cancela el día y anula el cobro pendiente", async () => {
    montar({
      perros: [perro({ diaDePrueba: { estado: "agendado", fecha: "2026-10-29" } })],
      estadiasJardin: [estadia("2026-10-29", { estado: "esperada" })],
      pagos: [cobro()],
    });

    const { estadia: cancelada, aDevolver } = await aprobarSinDiaDePrueba(
      repo,
      "perro-1",
      AHORA,
    );

    expect(cancelada?.id).toBe("est-1");
    expect(aDevolver).toBe(0);
    expect((await repo.estadiasJardin.obtener("est-1"))?.estado).toBe("cancelada");
    const pago = await repo.pagos.obtener("pago-1");
    expect(pago).toMatchObject({ monto: 0, estado: "reembolsado" });
    expect(pago?.venceEn).toBeUndefined();
  });

  // Mañana a primera hora: con el dueño cancelando sería tardío y le
  // costaría el cargo. Acá no canceló él, así que no hay política de aviso.
  it("lo pagado vuelve entero aunque el día sea mañana", async () => {
    montar({
      perros: [perro({ diaDePrueba: { estado: "agendado", fecha: "2026-10-23" } })],
      estadiasJardin: [estadia("2026-10-23", { estado: "esperada" })],
      pagos: [cobro({ estado: "pagado", pagadoEn: "2026-10-21T12:00:00.000Z" })],
    });

    const { aDevolver } = await aprobarSinDiaDePrueba(repo, "perro-1", AHORA);

    expect(aDevolver).toBe(10000);
    expect(await repo.pagos.obtener("pago-1")).toMatchObject({
      monto: 10000,
      estado: "reembolsado",
    });
  });

  it("la previa dice lo mismo que va a pasar, sin cambiar nada", async () => {
    montar({
      perros: [perro({ diaDePrueba: { estado: "agendado", fecha: "2026-10-23" } })],
      estadiasJardin: [estadia("2026-10-23", { estado: "esperada" })],
      pagos: [cobro({ estado: "pagado" })],
    });

    const previa = await previaDeAprobarSinDiaDePrueba(repo, "perro-1");

    expect(previa.estadia?.id).toBe("est-1");
    expect(previa.aDevolver).toBe(10000);
    expect((await repo.perros.obtener("perro-1"))?.diaDePrueba.estado).toBe("agendado");
    expect((await repo.pagos.obtener("pago-1"))?.estado).toBe("pagado");
  });

  // Si algo falla a mitad de camino, volver a tocar el botón termina lo que
  // faltó sin volver a tocar lo que ya se hizo.
  it("repetirlo a medias termina lo que faltó", async () => {
    montar({
      perros: [perro({ diaDePrueba: { estado: "agendado", fecha: "2026-10-29" } })],
      estadiasJardin: [estadia("2026-10-29", { estado: "cancelada" })],
      pagos: [cobro({ estado: "reembolsado", monto: 0 })],
    });

    const { perro: aprobado, estadia: cancelada } = await aprobarSinDiaDePrueba(
      repo,
      "perro-1",
      AHORA,
    );
    expect(aprobado.diaDePrueba.estado).toBe("aprobado");
    expect(cancelada).toBeNull();
  });

  it("no toca un día de jardín normal del mismo perro", async () => {
    montar({
      perros: [perro({ diaDePrueba: { estado: "pendiente" } })],
      estadiasJardin: [
        estadia("2026-10-29", { estado: "esperada", origen: "dia_suelto" }),
      ],
    });

    await aprobarSinDiaDePrueba(repo, "perro-1", AHORA);
    expect((await repo.estadiasJardin.obtener("est-1"))?.estado).toBe("esperada");
  });

  it("no se aprueba dos veces", async () => {
    montar({ perros: [perro({ diaDePrueba: { estado: "aprobado" } })] });
    await expect(aprobarSinDiaDePrueba(repo, "perro-1", AHORA)).rejects.toThrow(
      "ya está aprobado",
    );
  });

  // La casa ya lo miró y dijo que no: eso no es saltarse una evaluación.
  it("no se salta un rechazo", async () => {
    montar({
      perros: [perro({ diaDePrueba: { estado: "rechazado", nota: "brusco" } })],
    });
    await expect(aprobarSinDiaDePrueba(repo, "perro-1", AHORA)).rejects.toThrow(
      "no aprobó su día de prueba",
    );
  });

  it("si ya vino, lo que falta es el veredicto", async () => {
    montar({
      perros: [perro()],
      estadiasJardin: [estadia("2026-10-20", { estado: "finalizada" })],
    });
    await expect(aprobarSinDiaDePrueba(repo, "perro-1", AHORA)).rejects.toThrow(
      "ya vino a su día de prueba",
    );
  });

  it("si está en la casa ahora, tampoco", async () => {
    montar({
      perros: [perro({ diaDePrueba: { estado: "agendado", fecha: HOY } })],
      estadiasJardin: [estadia(HOY, { estado: "presente" })],
    });
    await expect(aprobarSinDiaDePrueba(repo, "perro-1", AHORA)).rejects.toThrow(
      "está en la casa",
    );
  });

  it("queda listo para reservar y el dueño se entera", async () => {
    montar({ perros: [perro({ diaDePrueba: { estado: "pendiente" } })] });
    await aprobarSinDiaDePrueba(repo, "perro-1", AHORA);
    const listos = await reciénAprobados(repo, "cli-1");
    expect(listos.map((p) => p.nombre)).toEqual(["Trufa"]);
  });
});

describe("inscritosSinDiaDePrueba", () => {
  it("trae los pendientes, el más reciente primero", async () => {
    montar({
      perros: [
        perro({
          id: "perro-1",
          nombre: "Trufa",
          diaDePrueba: { estado: "pendiente" },
          creadoEn: "2026-10-10T12:00:00.000Z",
        }),
        perro({
          id: "perro-2",
          nombre: "Mota",
          diaDePrueba: { estado: "pendiente" },
          creadoEn: "2026-10-21T12:00:00.000Z",
        }),
        perro({ id: "perro-3", nombre: "Agendada" }),
        perro({ id: "perro-4", nombre: "Lista", diaDePrueba: { estado: "aprobado" } }),
      ],
    });

    const inscritos = await inscritosSinDiaDePrueba(repo, HOY);
    expect(inscritos.map((x) => x.perro.nombre)).toEqual(["Mota", "Trufa"]);
    expect(inscritos[0].diasInscrito).toBe(1);
    expect(inscritos[0].cliente?.nombre).toBe("Camila");
  });

  it("sin pendientes no trae nada", async () => {
    montar({ perros: [perro({ diaDePrueba: { estado: "aprobado" } })] });
    await expect(inscritosSinDiaDePrueba(repo, HOY)).resolves.toEqual([]);
  });
});
