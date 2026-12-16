import { beforeEach, describe, expect, it } from "vitest";
import type { DatosPatoteca } from "@/lib/data/seed";
import { crearAlmacenMemoria } from "@/lib/repo/almacen";
import { CLAVE_ALMACEN, crearRepositorioLocal } from "@/lib/repo/local";
import type { RepositorioPatoteca } from "@/lib/repo/tipos";
import { hhmmDesdeMinutos, instanteEnHora } from "@/lib/utils/fecha";
import type {
  Cliente,
  EstadiaJardin,
  OrigenEstadia,
  Perro,
  PlanComprado,
  ReservaHotel,
} from "@/lib/types";
import { NEGOCIO } from "@/lib/config/negocio";
import {
  cargarDiaDeStaff,
  deshacerLlegadaJardin,
  IngresoBloqueado,
  opcionesDeRetiro,
  registrarIngreso,
  registrarNocheSinReserva,
  revisarIngreso,
  registrarLlegadaHotel,
  registrarLlegadaJardin,
  registrarSalidaHotel,
  registrarSalidaJardin,
} from "./asistencia";
import { llegadasPorDecidir, saldosPorEmitir } from "./cobros-pendientes";

const DIA = "2026-06-15";
const en = (hora: string, dia = DIA) => instanteEnHora(dia, hora);

const CLIENTE: Cliente = {
  id: "cli-001",
  nombre: "Javiera",
  apellido: "Soto",
  email: "javiera@correo.cl",
  telefono: "+569 1111 1111",
  comuna: "Providencia",
  creadoEn: en("10:00", "2026-01-01"),
};

const PELUSA: Perro = {
  id: "perro-001",
  clienteId: CLIENTE.id,
  nombre: "Pelusa",
  raza: "Quiltro",
  pesoKg: 12,
  sexo: "hembra",
  esterilizado: true,
  vacunas: [],
  diaDePrueba: { estado: "aprobado" },
  creadoEn: en("10:00", "2026-01-01"),
};

function estadia(origen: OrigenEstadia = "dia_suelto"): EstadiaJardin {
  return {
    id: "est-001",
    clienteId: CLIENTE.id,
    perroId: PELUSA.id,
    fecha: DIA,
    inicioProgramado: en("08:00"),
    finProgramado: en("18:00"),
    origen,
    planId: origen === "plan" ? "plan-001" : undefined,
    estado: "esperada",
    creadaEn: en("10:00", "2026-06-10"),
  };
}

const PLAN: PlanComprado = {
  id: "plan-001",
  clienteId: CLIENTE.id,
  perroId: PELUSA.id,
  tipo: "dias",
  diasTotales: 20,
  diasUsados: 3,
  compradoEn: en("10:00", "2026-06-01"),
  venceEn: "2026-06-30",
  precio: 280_000,
};

const RESERVA: ReservaHotel = {
  id: "res-001",
  clienteId: CLIENTE.id,
  perroId: PELUSA.id,
  inicioProgramado: en("10:00", "2026-06-14"),
  finProgramado: en("10:00", "2026-06-16"),
  paseosContratados: 0,
  estado: "confirmada",
  cotizacion: {
    lineas: [{ concepto: "Alojamiento", monto: 48_000 }],
    subtotal: 48_000,
    descuentos: [],
    total: 48_000,
    abono: 14_400,
  },
  abonoPagado: true,
  creadaEn: en("10:00", "2026-06-01"),
};

let repo: RepositorioPatoteca;

function montar(datos: Partial<DatosPatoteca>) {
  const almacen = crearAlmacenMemoria();
  almacen.escribir(CLAVE_ALMACEN, {
    hoy: DIA,
    clientes: [CLIENTE],
    perros: [PELUSA],
    ...datos,
  } as DatosPatoteca);
  repo = crearRepositorioLocal({ almacen });
}

beforeEach(() => montar({ estadiasJardin: [estadia()] }));

describe("check-in de jardín", () => {
  it("registra la hora real de llegada", async () => {
    const resultado = await registrarLlegadaJardin(repo, "est-001", en("08:12"));
    expect(resultado.estado).toBe("presente");
    expect(resultado.inicioReal).toBe(en("08:12"));
  });

  it("se puede deshacer si fue por error", async () => {
    await registrarLlegadaJardin(repo, "est-001", en("08:12"));
    const vuelta = await deshacerLlegadaJardin(repo, "est-001");
    expect(vuelta.estado).toBe("esperada");
    expect(vuelta.inicioReal).toBeUndefined();
  });
});

describe("check-out de jardín", () => {
  it("guarda la hora real y la cotización, sin emitir ningún cobro", async () => {
    await registrarLlegadaJardin(repo, "est-001", en("08:00"));
    const { estadia: cerrada, recargo } = await registrarSalidaJardin(
      repo,
      "est-001",
      en("17:30"),
    );

    expect(cerrada.estado).toBe("finalizada");
    expect(cerrada.finReal).toBe(en("17:30"));
    expect(cerrada.cotizacion?.total).toBe(18_000);
    expect(recargo).toBe(0);
    // La jornada ya se pagó al agendarla. Cerrar registra lo que pasó.
    expect(await repo.pagos.listar()).toEqual([]);
  });

  it("bajo 4 horas cobra el tramo barato", async () => {
    await registrarLlegadaJardin(repo, "est-001", en("09:00"));
    const { estadia: cerrada } = await registrarSalidaJardin(
      repo,
      "est-001",
      en("12:30"),
    );
    expect(cerrada.cotizacion?.total).toBe(10_000);
  });

  it("entre 4 y 8 horas cobra el tramo medio", async () => {
    await registrarLlegadaJardin(repo, "est-001", en("09:00"));
    const { estadia: cerrada } = await registrarSalidaJardin(
      repo,
      "est-001",
      en("14:30"),
    );
    expect(cerrada.cotizacion?.total).toBe(16_000);
  });

  it("calcula el retiro tarde desde la hora real, pero no lo cobra", async () => {
    // Un día suelto: el cargo fijo de después de las 21:00.
    await registrarLlegadaJardin(repo, "est-001", en("08:00"));
    const { recargo, minutosDeAtraso, atrasoDesde } = await registrarSalidaJardin(
      repo,
      "est-001",
      en("21:30"),
    );

    expect(minutosDeAtraso).toBe(30);
    expect(atrasoDesde).toBe("21:00");
    expect(recargo).toBe(5_000);
    // Queda calculado y a la espera: cobrarlo o perdonarlo lo decide
    // Administración, no quien está entregando al perro en la puerta.
    expect(await repo.pagos.listar()).toEqual([]);
  });

  it("el día suelto no tiene retiro tarde hasta las 21:00", async () => {
    await registrarLlegadaJardin(repo, "est-001", en("08:00"));
    const salida = await registrarSalidaJardin(repo, "est-001", en("20:30"));
    expect(salida.recargo).toBe(0);
    // Sin recargo no hay atraso que avisarle al cuidador.
    expect(salida.minutosDeAtraso).toBe(0);
  });

  it("con plan se cuenta desde el cierre: el pack cubre el horario del jardín", async () => {
    montar({ estadiasJardin: [estadia("plan")], planes: [PLAN] });
    await registrarLlegadaJardin(repo, "est-001", en("08:00"));
    const salida = await registrarSalidaJardin(repo, "est-001", en("20:30"));

    // Tres bloques de media hora desde las 19:00.
    expect(salida.recargo).toBe(1_500);
    expect(salida.minutosDeAtraso).toBe(90);
    expect(salida.atrasoDesde).toBe("19:00");
    expect(await repo.pagos.listar()).toEqual([]);
  });

  it("con plan no hay gracia: diez minutos tarde ya quedan anotados", async () => {
    montar({ estadiasJardin: [estadia("plan")], planes: [PLAN] });
    await registrarLlegadaJardin(repo, "est-001", en("08:00"));
    const { recargo } = await registrarSalidaJardin(repo, "est-001", en("19:10"));
    expect(recargo).toBe(500);
  });

  it("cerrar dos veces deja la última hora, y sigue sin cobrar nada", async () => {
    await registrarLlegadaJardin(repo, "est-001", en("08:00"));
    await registrarSalidaJardin(repo, "est-001", en("17:30"));
    const { estadia: cerrada, recargo } = await registrarSalidaJardin(
      repo,
      "est-001",
      en("21:30"),
    );

    expect(cerrada.finReal).toBe(en("21:30"));
    expect(recargo).toBe(5_000);
    expect(await repo.pagos.listar()).toEqual([]);
  });

  it("el día del plan no se descuenta en el check-in: ya se descontó al agendar", async () => {
    montar({ estadiasJardin: [estadia("plan")], planes: [PLAN] });
    await registrarLlegadaJardin(repo, "est-001", en("08:00"));
    await registrarSalidaJardin(repo, "est-001", en("17:30"));

    expect((await repo.planes.obtener("plan-001"))!.diasUsados).toBe(3);
  });
});

describe("hotel", () => {
  beforeEach(() => montar({ reservasHotel: [RESERVA], estadiasJardin: [] }));

  it("registra la llegada", async () => {
    const reserva = await registrarLlegadaHotel(
      repo,
      "res-001",
      en("10:30", "2026-06-14"),
    );
    expect(reserva.estado).toBe("en_curso");
  });

  it("al salir a tiempo cobra el saldo contra el abono", async () => {
    await registrarLlegadaHotel(repo, "res-001", en("10:00", "2026-06-14"));
    const { saldoPorCobrar, diferencia } = await registrarSalidaHotel(
      repo,
      "res-001",
      en("10:00", "2026-06-16"),
    );

    expect(diferencia).toBe(0);
    expect(saldoPorCobrar).toBe(48_000 - 14_400);
  });

  it("irse tarde recalcula el total con las horas extra", async () => {
    await registrarLlegadaHotel(repo, "res-001", en("10:00", "2026-06-14"));
    const { reserva, diferencia } = await registrarSalidaHotel(
      repo,
      "res-001",
      en("15:00", "2026-06-16"),
    );

    // 2 noches + 5 h de atraso, con 2 h de tolerancia: 3 horas extra.
    expect(reserva.cotizacion.total).toBe(51_000);
    expect(diferencia).toBe(3_000);
  });

  it("irse antes no inventa un cobro negativo", async () => {
    await registrarLlegadaHotel(repo, "res-001", en("10:00", "2026-06-14"));
    const { saldoPorCobrar } = await registrarSalidaHotel(
      repo,
      "res-001",
      en("10:00", "2026-06-15"),
    );
    expect(saldoPorCobrar).toBeGreaterThanOrEqual(0);
  });
});

describe("cargarDiaDeStaff", () => {
  it("separa esperados de presentes", async () => {
    montar({
      estadiasJardin: [
        estadia(),
        { ...estadia(), id: "est-002", estado: "presente", inicioReal: en("08:05") },
      ],
      reservasHotel: [RESERVA],
    });

    const dia = await cargarDiaDeStaff(repo, DIA);
    expect(dia.esperados).toBe(2); // una estadía esperada + la reserva confirmada
    expect(dia.presentes).toBe(1);
  });

  it("calcula la ocupación con hotel y jardín juntos", async () => {
    montar({
      estadiasJardin: [{ ...estadia(), estado: "presente" }],
      reservasHotel: [{ ...RESERVA, estado: "en_curso" }],
    });

    const dia = await cargarDiaDeStaff(repo, DIA);
    expect(dia.capacidad).toBe(25);
    expect(dia.ocupacion.perrosHotel).toBe(1);
    expect(dia.ocupacion.perrosJardin).toBe(1);
    // Mismo perro en las dos líneas: el pico no lo cuenta dos veces por serie,
    // pero sí suma las dos ocupaciones simultáneas.
    expect(dia.ocupacion.pico).toBe(2);
  });
});

describe("ingreso no planificado", () => {
  const SIN_ESTADIAS = { estadiasJardin: [], reservasHotel: [] };

  function perroAdmisible(sobrescribir: Partial<Perro> = {}): Perro {
    return {
      ...PELUSA,
      vacunas: NEGOCIO.admision.vacunasObligatorias.map((tipo) => ({
        tipo,
        fechaAplicacion: "2026-01-01",
        fechaVencimiento: "2027-01-01",
      })),
      desparasitadoHasta: "2027-01-01",
      sociable: true,
      ...sobrescribir,
    };
  }

  beforeEach(() => {
    montar({ ...SIN_ESTADIAS, perros: [perroAdmisible()] });
  });

  it("registra al perro que llegó sin reserva, ya adentro", async () => {
    const { estadia } = await registrarIngreso(repo, {
      perroId: PELUSA.id,
      ahora: en("10:00"),
    });

    expect(estadia.estado).toBe("presente");
    expect(estadia.inicioReal).toBe(en("10:00"));
    expect(estadia.fecha).toBe(DIA);
    expect(estadia.origen).toBe("dia_suelto");
  });

  it("la jornada termina al cierre si no le dicen otra cosa", async () => {
    const { estadia } = await registrarIngreso(repo, {
      perroId: PELUSA.id,
      ahora: en("10:00"),
    });
    expect(estadia.finProgramado).toBe(en("19:00"));
  });

  it("respeta la hora de retiro que indique el staff", async () => {
    const { estadia } = await registrarIngreso(repo, {
      perroId: PELUSA.id,
      ahora: en("10:00"),
      finEstimadoMinutos: 14 * 60,
    });
    expect(estadia.finProgramado).toBe(en("14:00"));
    expect(estadia.cotizacion?.total).toBe(16_000);
  });

  it("usa el plan del perro y le descuenta el día", async () => {
    montar({ ...SIN_ESTADIAS, perros: [perroAdmisible()], planes: [PLAN] });

    const { estadia, planUsado } = await registrarIngreso(repo, {
      perroId: PELUSA.id,
      ahora: en("10:00"),
    });

    expect(estadia.origen).toBe("plan");
    expect(estadia.planId).toBe(PLAN.id);
    expect(estadia.cotizacion?.total).toBe(0);
    expect(planUsado?.diasUsados).toBe(PLAN.diasUsados + 1);
  });

  it("después queda listo para el check-out normal", async () => {
    const { estadia } = await registrarIngreso(repo, {
      perroId: PELUSA.id,
      ahora: en("10:00"),
    });
    const { recargo } = await registrarSalidaJardin(
      repo,
      estadia.id,
      en("21:30"),
    );
    expect(recargo).toBe(5_000);
  });

  it("no deja registrar dos veces al mismo perro el mismo día", async () => {
    await registrarIngreso(repo, { perroId: PELUSA.id, ahora: en("10:00") });
    await expect(
      registrarIngreso(repo, { perroId: PELUSA.id, ahora: en("11:00") }),
    ).rejects.toThrow(IngresoBloqueado);
  });

  it("no lo deja pasar si no cumple admisión, pero dice por qué", async () => {
    montar({
      ...SIN_ESTADIAS,
      perros: [perroAdmisible({ diaDePrueba: { estado: "pendiente" } })],
    });

    const revision = await revisarIngreso(repo, {
      perroId: PELUSA.id,
      ahora: en("10:00"),
    });
    expect(revision.sinReparos).toBe(false);
    expect(revision.admision.problemas[0].motivo).toBe("dia_de_prueba");

    await expect(
      registrarIngreso(repo, { perroId: PELUSA.id, ahora: en("10:00") }),
    ).rejects.toThrow(IngresoBloqueado);
  });

  it("con reparos igual se puede forzar: el perro ya está en la puerta", async () => {
    montar({
      ...SIN_ESTADIAS,
      perros: [
        perroAdmisible({
          vacunas: NEGOCIO.admision.vacunasObligatorias.map((tipo) => ({
            tipo,
            fechaAplicacion: "2024-01-01",
            fechaVencimiento: "2025-01-01",
          })),
        }),
      ],
    });

    const { estadia } = await registrarIngreso(repo, {
      perroId: PELUSA.id,
      ahora: en("10:00"),
      forzar: true,
    });
    expect(estadia.estado).toBe("presente");
  });

  it("el día de prueba NO se fuerza: por acá solo entran clientes", async () => {
    // Todo lo demás se fuerza porque el perro ya está en la puerta y la
    // decisión es de quien lo está mirando. Esto no: la jornada completa en
    // la casa es exactamente lo que el día de prueba evalúa, así que dejarlo
    // entrar sería saltarse la evaluación, no decidir sobre ella.
    for (const estado of ["pendiente", "agendado", "rechazado"] as const) {
      montar({
        ...SIN_ESTADIAS,
        perros: [perroAdmisible({ diaDePrueba: { estado } })],
      });

      await expect(
        registrarIngreso(repo, {
          perroId: PELUSA.id,
          ahora: en("10:00"),
          forzar: true,
        }),
      ).rejects.toThrow(/todavía no es cliente/);
    }
  });

  it("avisa cuando no queda cupo", async () => {
    const llenos: EstadiaJardin[] = Array.from({ length: 25 }, (_, i) => ({
      ...estadia(),
      id: `est-${i}`,
      perroId: `otro-${i}`,
      estado: "presente" as const,
      inicioProgramado: en("08:00"),
      finProgramado: en("18:00"),
    }));
    montar({ estadiasJardin: llenos, perros: [perroAdmisible()] });

    const revision = await revisarIngreso(repo, {
      perroId: PELUSA.id,
      ahora: en("10:00"),
    });

    expect(revision.cuposDisponibles).toBe(0);
    expect(revision.capacidad.hayCupo).toBe(false);
    expect(revision.sinReparos).toBe(false);
  });

  it("muestra cuántos cupos quedan de verdad", async () => {
    const algunos: EstadiaJardin[] = Array.from({ length: 10 }, (_, i) => ({
      ...estadia(),
      id: `est-${i}`,
      perroId: `otro-${i}`,
      estado: "presente" as const,
    }));
    montar({ estadiasJardin: algunos, perros: [perroAdmisible()] });

    const revision = await revisarIngreso(repo, {
      perroId: PELUSA.id,
      ahora: en("10:00"),
    });
    expect(revision.cuposDisponibles).toBe(15);
  });

  it("el segundo perro del mismo dueño lleva su descuento", async () => {
    const otroPerro: Perro = { ...perroAdmisible(), id: "perro-002", nombre: "Rocco" };
    montar({
      estadiasJardin: [{ ...estadia(), estado: "presente" }],
      perros: [perroAdmisible(), otroPerro],
    });

    const revision = await revisarIngreso(repo, {
      perroId: "perro-002",
      ahora: en("10:00"),
    });
    expect(revision.cotizacionEstimada.descuentos[0].porcentaje).toBe(0.2);
  });
});

describe("el que llega sin reserva y se queda a dormir", () => {
  // Lo decidió la dueña el 16-12-2026: paga noche de hotel, no un día de
  // jardín por horas.
  const MANANA = "2026-06-16";

  function perroAdmisible(): Perro {
    return {
      ...PELUSA,
      vacunas: NEGOCIO.admision.vacunasObligatorias.map((tipo) => ({
        tipo,
        fechaAplicacion: "2026-01-01",
        fechaVencimiento: "2027-01-01",
      })),
      desparasitadoHasta: "2027-01-01",
      sociable: true,
    };
  }

  beforeEach(() => {
    montar({ estadiasJardin: [], reservasHotel: [], perros: [perroAdmisible()] });
  });

  it("entra como noche de hotel ya en curso, sin abono", async () => {
    const { reserva } = await registrarNocheSinReserva(repo, {
      perroId: PELUSA.id,
      ahora: en("22:10"),
      marcadoPor: "staff-ana",
    });

    expect(reserva.estado).toBe("en_curso");
    expect(reserva.inicioReal).toBe(en("22:10"));
    expect(reserva.inicioMarcadoEn).toBe(en("22:10"));
    expect(reserva.inicioMarcadoPor).toBe("staff-ana");
    // Un bloque: es lo que paga, y lo que se estima que se queda.
    expect(reserva.finProgramado).toBe(en("22:10", MANANA));
    expect(reserva.cotizacion.total).toBe(24_000);
    expect(reserva.cotizacion.abono).toBe(0);
    expect(await repo.estadiasJardin.porFecha(DIA)).toHaveLength(0);
  });

  it("la revisión lo cotiza como hotel y no ofrece el plan", async () => {
    montar({
      estadiasJardin: [],
      reservasHotel: [],
      perros: [perroAdmisible()],
      planes: [PLAN],
    });

    const revision = await revisarIngreso(repo, {
      perroId: PELUSA.id,
      ahora: en("22:10"),
      seQuedaADormir: true,
    });

    expect(revision.linea).toBe("hotel");
    expect(revision.planDisponible).toBeNull();
    expect(revision.cotizacionEstimada.total).toBe(24_000);

    await registrarNocheSinReserva(repo, {
      perroId: PELUSA.id,
      ahora: en("22:10"),
    });
    // El plan de jardín no cubre el hotel: el pack queda como estaba.
    expect((await repo.planes.obtener(PLAN.id))?.diasUsados).toBe(
      PLAN.diasUsados,
    );
  });

  it("al día siguiente sigue en el Hoy, para marcarle la salida", async () => {
    await registrarNocheSinReserva(repo, {
      perroId: PELUSA.id,
      ahora: en("22:10"),
    });

    const manana = await cargarDiaDeStaff(repo, MANANA);
    expect(manana.reservas.map((r) => r.estado)).toEqual(["en_curso"]);
    expect(manana.presentes).toBe(1);
  });

  it("al irse, la noche entera queda por emitir, y la llegada por decidir", async () => {
    const { reserva } = await registrarNocheSinReserva(repo, {
      perroId: PELUSA.id,
      ahora: en("22:10"),
    });

    const salida = await registrarSalidaHotel(
      repo,
      reserva.id,
      en("09:00", MANANA),
    );
    expect(salida.saldoPorCobrar).toBe(24_000);

    const saldos = await saldosPorEmitir(repo);
    expect(saldos.map((s) => s.saldo)).toEqual([24_000]);

    // El recargo por llegar de noche, como en cualquier hotel: lo decide
    // Administración.
    const llegadas = await llegadasPorDecidir(repo);
    expect(llegadas).toHaveLength(1);
    expect(llegadas[0]).toMatchObject({ linea: "hotel", monto: 8_000 });
  });

  it("si se pasa del bloque, paga las horas como cualquier hotel", async () => {
    const { reserva } = await registrarNocheSinReserva(repo, {
      perroId: PELUSA.id,
      ahora: en("22:00"),
    });

    // 24 h + 2 h de tolerancia + 1 h iniciada.
    const salida = await registrarSalidaHotel(
      repo,
      reserva.id,
      en("00:30", "2026-06-17"),
    );
    expect(salida.saldoPorCobrar).toBe(24_000 + 1_000);
  });

  it("el cupo se revisa también mañana", async () => {
    const mananaLleno: EstadiaJardin[] = Array.from({ length: 25 }, (_, i) => ({
      ...estadia(),
      id: `est-${i}`,
      perroId: `otro-${i}`,
      fecha: MANANA,
      inicioProgramado: en("08:00", MANANA),
      finProgramado: en("18:00", MANANA),
    }));
    montar({
      estadiasJardin: mananaLleno,
      reservasHotel: [],
      perros: [perroAdmisible()],
    });

    const revision = await revisarIngreso(repo, {
      perroId: PELUSA.id,
      ahora: en("22:10"),
      seQuedaADormir: true,
    });
    expect(revision.capacidad.hayCupo).toBe(false);
    expect(revision.cuposDisponibles).toBe(0);
    expect(revision.sinReparos).toBe(false);
  });

  it("no lo registra si ya tiene hotel en esas horas", async () => {
    montar({
      estadiasJardin: [],
      reservasHotel: [RESERVA],
      perros: [perroAdmisible()],
    });

    const revision = await revisarIngreso(repo, {
      perroId: PELUSA.id,
      ahora: en("22:10"),
      seQuedaADormir: true,
    });
    expect(revision.reservaExistente?.id).toBe(RESERVA.id);

    await expect(
      registrarNocheSinReserva(repo, {
        perroId: PELUSA.id,
        ahora: en("22:10"),
        forzar: true,
      }),
    ).rejects.toThrow(/ya tiene hotel/);
  });

  it("el que no es cliente tampoco entra de noche", async () => {
    montar({
      estadiasJardin: [],
      reservasHotel: [],
      perros: [{ ...perroAdmisible(), diaDePrueba: { estado: "pendiente" } }],
    });

    await expect(
      registrarNocheSinReserva(repo, {
        perroId: PELUSA.id,
        ahora: en("22:10"),
        forzar: true,
      }),
    ).rejects.toThrow(/todavía no es cliente/);
  });
});

describe("opcionesDeRetiro", () => {
  it("redondea la media jornada a la media hora siguiente", () => {
    // 13:08 + 3 h = 16:08, redondeado a 16:30. Son 3 h 22 min: queda bajo el
    // tramo de 4 h, que es lo que define el precio barato.
    const opciones = opcionesDeRetiro(en("13:08"));
    expect(opciones[0].minutos).toBe(16 * 60 + 30);
    expect(opciones.at(-1)!.minutos).toBe(19 * 60);
  });

  it("la media jornada siempre cae dentro del tramo corto", () => {
    for (const hora of ["07:00", "08:31", "10:15", "11:59", "12:30"]) {
      const [primera] = opcionesDeRetiro(en(hora));
      const minutosDentro = primera.minutos - (Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3)));
      expect(minutosDentro).toBeLessThanOrEqual(
        NEGOCIO.jardin.horasJornadaCorta * 60,
      );
    }
  });

  it("la media jornada nunca pasa del cierre", () => {
    const opciones = opcionesDeRetiro(en("16:00"));
    expect(opciones.every((o) => o.minutos <= 19 * 60)).toBe(true);
  });

  it("no repite la misma hora dos veces", () => {
    const opciones = opcionesDeRetiro(en("17:00"));
    const minutos = opciones.map((o) => o.minutos);
    expect(new Set(minutos).size).toBe(minutos.length);
  });

  it("pasado el cierre sigue ofreciendo una hora, y es futura", () => {
    // Este test afirmaba lo contrario —que la lista quedaba vacía— y con eso
    // dejaba pasar el bug: quien llamaba se inventaba una hora de retiro
    // (el cierre, ya ocurrido) y la estadía nacía terminando antes de
    // empezar. Un rango invertido no ocupa ninguna franja, así que el día
    // desaparecía del calendario aunque los números lo contaran.
    const opciones = opcionesDeRetiro(en("19:30"));
    expect(opciones).toHaveLength(1);
    expect(opciones[0].minutos).toBe(20 * 60 + 30);
  });

  it("nunca devuelve vacío, y ninguna opción está en el pasado", () => {
    for (let minuto = 0; minuto < 24 * 60; minuto += 7) {
      const hora = hhmmDesdeMinutos(minuto);
      const opciones = opcionesDeRetiro(en(hora));
      expect(opciones.length, hora).toBeGreaterThan(0);
      for (const o of opciones) expect(o.minutos, hora).toBeGreaterThan(minuto);
    }
  });
});

describe("marcar a destiempo", () => {
  beforeEach(() => montar({ estadiasJardin: [estadia()] }));

  it("de un toque, las dos horas son la misma", async () => {
    // El caso normal: el perro está en la puerta y se marca ahí mismo.
    const llegada = await registrarLlegadaJardin(repo, "est-001", en("08:00"));
    expect(llegada.inicioReal).toBe(en("08:00"));
    expect(llegada.inicioMarcadoEn).toBe(en("08:00"));
  });

  it("marcando tarde, guarda la hora real y cuándo se apretó", async () => {
    // Llegó a las 8:00 y alcanzó a marcarlo a las 8:40.
    const llegada = await registrarLlegadaJardin(
      repo,
      "est-001",
      en("08:40"),
      en("08:00"),
    );
    expect(llegada.inicioReal).toBe(en("08:00"));
    expect(llegada.inicioMarcadoEn).toBe(en("08:40"));
  });

  it("corregir después no reescribe cuándo se marcó", async () => {
    // Lo que se corrige es el dato, no el registro de que alguien lo anotó
    // tarde: ese es justamente el que dice qué tan al día se está marcando.
    await registrarLlegadaJardin(repo, "est-001", en("08:40"));
    const corregida = await registrarLlegadaJardin(
      repo,
      "est-001",
      en("09:15"),
      en("08:00"),
    );

    expect(corregida.inicioReal).toBe(en("08:00"));
    expect(corregida.inicioMarcadoEn).toBe(en("08:40"));
  });

  it("corregir el retiro VUELVE A COTIZAR", async () => {
    // Acá está lo que importa: de la hora real sale el tramo del día y el
    // recargo. Escribir el campo a mano habría dejado la hora corregida y el
    // cobro con el número viejo.
    await registrarLlegadaJardin(repo, "est-001", en("08:00"));
    const marcadoTarde = await registrarSalidaJardin(repo, "est-001", en("21:30"));
    expect(marcadoTarde.recargo).toBe(5_000);

    // En realidad se lo llevaron a las 17:30; el cuidador marcó a las 21:30.
    const corregido = await registrarSalidaJardin(
      repo,
      "est-001",
      en("21:30"),
      en("17:30"),
    );
    expect(corregido.recargo).toBe(0);
    expect(corregido.estadia.finReal).toBe(en("17:30"));
    expect(corregido.estadia.finMarcadoEn).toBe(en("21:30"));
    expect(corregido.estadia.cotizacion?.total).toBe(18_000);
  });

  it("el hotel sigue el mismo criterio", async () => {
    montar({ reservasHotel: [RESERVA], estadiasJardin: [] });
    await registrarLlegadaHotel(repo, "res-001", en("10:00", "2026-06-14"));
    const salida = await registrarSalidaHotel(
      repo,
      "res-001",
      en("18:00", "2026-06-16"),
      en("10:00", "2026-06-16"),
    );
    expect(salida.reserva.finReal).toBe(en("10:00", "2026-06-16"));
    expect(salida.reserva.finMarcadoEn).toBe(en("18:00", "2026-06-16"));
  });
});

describe("corregir no inventa una hora de marca", () => {
  it("una estadía vieja sin marca se queda sin ella", async () => {
    // Las que vienen de antes de que el campo existiera. "No se sabe" es la
    // respuesta correcta; ponerle la hora en que alguien la editó le
    // inventaría un atraso que nunca ocurrió.
    montar({
      estadiasJardin: [
        { ...estadia(), estado: "presente", inicioReal: en("08:00") },
      ],
    });

    const corregida = await registrarLlegadaJardin(
      repo,
      "est-001",
      en("20:00"),
      en("07:15"),
    );
    expect(corregida.inicioReal).toBe(en("07:15"));
    expect(corregida.inicioMarcadoEn).toBeUndefined();
  });
});

describe("quién marcó", () => {
  beforeEach(() => montar({ estadiasJardin: [estadia()] }));

  // Va con la hora de marca y por el mismo motivo: corregir un dato no es
  // marcar de nuevo, así que la firma se queda con la de la primera vez.
  // Si no, quien ordena un registro viejo aparecería trabajando ese día.
  it("corregir la llegada no cambia quién la marcó", async () => {
    await registrarLlegadaJardin(repo, "est-001", en("08:12"), en("08:12"), "p-maria");
    const corregida = await registrarLlegadaJardin(
      repo, "est-001", en("09:00"), en("08:00"), "p-otra",
    );
    expect(corregida.inicioMarcadoPor).toBe("p-maria");
    expect(corregida.inicioReal).toBe(en("08:00"));
  });

  it("la llegada y la salida las puede firmar gente distinta", async () => {
    await registrarLlegadaJardin(repo, "est-001", en("08:00"), en("08:00"), "p-manana");
    const { estadia } = await registrarSalidaJardin(
      repo, "est-001", en("18:00"), en("18:00"), "p-tarde",
    );
    expect(estadia.inicioMarcadoPor).toBe("p-manana");
    expect(estadia.finMarcadoPor).toBe("p-tarde");
  });

  // En el prototipo no hay cuentas: la marca queda sin firma y la planilla
  // lo muestra como "no se sabe", que es la verdad.
  it("sin quién, la marca queda sin firma", async () => {
    const e = await registrarLlegadaJardin(repo, "est-001", en("08:12"));
    expect(e.inicioMarcadoPor).toBeUndefined();
  });
});

describe("el perro que llega sin reserva, marcado a destiempo", () => {
  // Pasó en producción: se registró a las 20:48 a un perro que había
  // llegado en la tarde, y después se corrigió la hora de llegada.
  const VACUNADA: Perro = {
    ...PELUSA,
    vacunas: NEGOCIO.admision.vacunasObligatorias.map((tipo) => ({
      tipo,
      fechaAplicacion: "2026-01-01",
      fechaVencimiento: "2027-01-01",
    })),
    desparasitadoHasta: "2027-01-01",
    sociable: true,
  };

  beforeEach(() =>
    montar({ estadiasJardin: [], reservasHotel: [], perros: [VACUNADA] }),
  );

  const ingresar = () =>
    registrarIngreso(repo, {
      perroId: PELUSA.id,
      ahora: en("20:48"),
      finEstimadoMinutos: 22 * 60,
      marcadoPor: "staff-carla",
    });

  it("no nace con recargo: el retiro es una estimación", async () => {
    const { estadia } = await ingresar();
    expect(estadia.cotizacion?.lineas).toHaveLength(1);
    expect(estadia.cotizacion?.total).toBe(10_000);
  });

  it("registrarlo deja su marca de llegada, con quién", async () => {
    const { estadia } = await ingresar();
    expect(estadia.inicioMarcadoEn).toBe(en("20:48"));
    expect(estadia.inicioMarcadoPor).toBe("staff-carla");
  });

  it("corregir la llegada vuelve a cotizar el tramo", async () => {
    const { estadia } = await ingresar();
    const corregida = await registrarLlegadaJardin(
      repo,
      estadia.id,
      en("20:50"),
      en("15:00"),
    );

    expect(corregida.inicioReal).toBe(en("15:00"));
    expect(corregida.estado).toBe("presente");
    // De las 15:00 al retiro estimado son 7 horas: tramo medio.
    expect(corregida.cotizacion?.total).toBe(16_000);
    // Y la marca sigue diciendo cuándo se apretó el botón.
    expect(corregida.inicioMarcadoEn).toBe(en("20:48"));
    expect(corregida.inicioMarcadoPor).toBe("staff-carla");
  });

  it("el retiro cotiza con la llegada corregida", async () => {
    const { estadia } = await ingresar();
    await registrarLlegadaJardin(repo, estadia.id, en("20:50"), en("15:00"));
    const salida = await registrarSalidaJardin(repo, estadia.id, en("21:30"));

    // De las 15:00 a las 21:30: tramo medio, y el cargo fijo por irse
    // pasadas las 21:00.
    expect(salida.estadia.cotizacion?.lineas.map((l) => l.monto)).toEqual([
      16_000, 5_000,
    ]);
    expect(salida.minutosDeAtraso).toBe(30);
  });

  it("corregir la llegada de un perro que ya se fue no lo trae de vuelta", async () => {
    const { estadia } = await ingresar();
    await registrarSalidaJardin(repo, estadia.id, en("21:30"));

    const corregida = await registrarLlegadaJardin(
      repo,
      estadia.id,
      en("21:40"),
      en("15:00"),
    );

    expect(corregida.estado).toBe("finalizada");
    expect(corregida.finReal).toBe(en("21:30"));
    // Y el cobro no se queda con el número de antes: con la llegada real
    // vino en horario, así que irse pasadas las 21:00 sí tiene su cargo.
    expect(corregida.cotizacion?.lineas.map((l) => l.monto)).toEqual([
      16_000, 5_000,
    ]);
  });

  it("la primera marca de un día agendado no toca lo cotizado", async () => {
    montar({ estadiasJardin: [estadia()] });
    const antes = (await repo.estadiasJardin.obtener("est-001"))?.cotizacion;
    const llegada = await registrarLlegadaJardin(repo, "est-001", en("08:20"));
    expect(llegada.cotizacion).toEqual(antes);
  });

  it("el retiro conserva el descuento de segundo perro", async () => {
    const HERMANO: Perro = { ...VACUNADA, id: "perro-002", nombre: "Moro" };
    montar({
      estadiasJardin: [],
      reservasHotel: [],
      perros: [VACUNADA, HERMANO],
    });
    await registrarIngreso(repo, { perroId: PELUSA.id, ahora: en("09:00") });
    const { estadia: segundo } = await registrarIngreso(repo, {
      perroId: HERMANO.id,
      ahora: en("09:05"),
    });
    expect(segundo.cotizacion?.descuentos).toHaveLength(1);

    const salida = await registrarSalidaJardin(repo, segundo.id, en("18:00"));
    expect(salida.estadia.cotizacion?.descuentos).toHaveLength(1);
    expect(salida.estadia.cotizacion?.total).toBe(14_400);
  });

  it("llegó de verdad con el jardín cerrado: el retiro no le suma recargo por hora", async () => {
    // La llegada a las 20:48 era la real. Paga el día corto; no hay
    // "fuera de horario" que avisarle al cuidador ni que decidir después.
    const { estadia } = await ingresar();
    const salida = await registrarSalidaJardin(repo, estadia.id, en("22:10"));

    expect(salida.minutosDeAtraso).toBe(0);
    expect(salida.recargo).toBe(0);
    expect(salida.estadia.cotizacion?.lineas).toHaveLength(1);
    expect(salida.estadia.cotizacion?.total).toBe(10_000);
  });

  it("en el hotel, corregir la llegada tampoco reabre la estadía", async () => {
    montar({ reservasHotel: [RESERVA], estadiasJardin: [] });
    await registrarLlegadaHotel(repo, "res-001", en("10:00", "2026-06-14"));
    await registrarSalidaHotel(repo, "res-001", en("10:00", "2026-06-16"));

    const corregida = await registrarLlegadaHotel(
      repo,
      "res-001",
      en("11:00", "2026-06-16"),
      en("09:00", "2026-06-14"),
    );
    expect(corregida.estado).toBe("finalizada");
    expect(corregida.inicioReal).toBe(en("09:00", "2026-06-14"));
  });
});
