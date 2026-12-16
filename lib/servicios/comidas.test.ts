import { beforeEach, describe, expect, it } from "vitest";
import type { DatosPatoteca } from "@/lib/data/seed";
import { crearAlmacenMemoria } from "@/lib/repo/almacen";
import { CLAVE_ALMACEN, crearRepositorioLocal } from "@/lib/repo/local";
import type { RepositorioPatoteca } from "@/lib/repo/tipos";
import { comidasPendientes } from "@/lib/rules/comidas";
import { instanteEnHora } from "@/lib/utils/fecha";
import type { EstadiaJardin, Perro, ReservaHotel } from "@/lib/types";
import {
  ComidaRechazada,
  cargarComidasDelDia,
  marcarComida,
  visitasDelDia,
} from "./comidas";

const DIA = "2026-06-15";
const en = (hora: string, dia = DIA) => instanteEnHora(dia, hora);

function estadia(extra: Partial<EstadiaJardin>): EstadiaJardin {
  return {
    id: "est-001",
    clienteId: "cli-001",
    perroId: "perro-001",
    fecha: DIA,
    inicioProgramado: en("09:00"),
    finProgramado: en("18:00"),
    origen: "dia_suelto",
    estado: "esperada",
    creadaEn: en("10:00", "2026-06-10"),
    ...extra,
  };
}

function reserva(extra: Partial<ReservaHotel>): ReservaHotel {
  return {
    id: "res-001",
    clienteId: "cli-001",
    perroId: "perro-002",
    inicioProgramado: en("10:00", "2026-06-14"),
    finProgramado: en("10:00", "2026-06-16"),
    paseosContratados: 0,
    estado: "confirmada",
    cotizacion: { lineas: [], subtotal: 0, descuentos: [], total: 0, abono: 0 },
    abonoPagado: true,
    creadaEn: en("10:00", "2026-06-01"),
    ...extra,
  };
}

describe("visitasDelDia", () => {
  it("el que no ha llegado cuenta con sus horas agendadas", () => {
    const [visita] = visitasDelDia([estadia({})], [], en("08:00"));
    expect(visita).toMatchObject({
      situacion: "por_llegar",
      desde: en("09:00"),
      hasta: en("18:00"),
    });
  });

  it("el que está en la casa cuenta desde que llegó de verdad", () => {
    const [visita] = visitasDelDia(
      [estadia({ estado: "presente", inicioReal: en("11:20") })],
      [],
      en("12:00"),
    );
    expect(visita).toMatchObject({ situacion: "en_la_casa", desde: en("11:20") });
  });

  it("si sigue acá pasada su hora de retiro, sigue contando", () => {
    // Debía irse a las 18:00 y a las 19:40 sigue en la casa: también cena.
    const [visita] = visitasDelDia(
      [estadia({ estado: "presente", inicioReal: en("09:00") })],
      [],
      en("19:40"),
    );
    expect(visita.hasta).toBe(en("19:40"));
  });

  it("el que ya se fue cuenta con sus horas reales", () => {
    const [visita] = visitasDelDia(
      [
        estadia({
          estado: "finalizada",
          inicioReal: en("09:10"),
          finReal: en("12:30"),
        }),
      ],
      [],
      en("15:00"),
    );
    expect(visita).toMatchObject({
      situacion: "ya_se_fue",
      desde: en("09:10"),
      hasta: en("12:30"),
    });
  });

  it("el que canceló o no llegó no está", () => {
    expect(
      visitasDelDia(
        [estadia({ estado: "cancelada" }), estadia({ id: "est-002", estado: "no_show" })],
        [reserva({ estado: "cancelada" })],
        en("12:00"),
      ),
    ).toEqual([]);
  });

  it("el hotel en curso cubre el día entero", () => {
    const [visita] = visitasDelDia(
      [],
      [reserva({ estado: "en_curso", inicioReal: en("10:05", "2026-06-14") })],
      en("12:00"),
    );
    expect(visita).toMatchObject({ linea: "hotel", situacion: "en_la_casa" });
    expect(visita.desde < en("08:00")).toBe(true);
    expect(visita.hasta > en("19:30")).toBe(true);
  });

  it("la reserva sin abono también se espera: si llega, hay que darle de comer", () => {
    const [visita] = visitasDelDia([], [reserva({ estado: "pendiente" })], en("12:00"));
    expect(visita.situacion).toBe("por_llegar");
  });
});

describe("marcar si comió", () => {
  const MAIA: Perro = {
    id: "perro-001",
    clienteId: "cli-001",
    nombre: "Maia",
    raza: "Poodle",
    pesoKg: 6,
    sexo: "hembra",
    esterilizado: true,
    vacunas: [],
    diaDePrueba: { estado: "aprobado" },
    alimentacion: {
      marca: "Hill's",
      unidad: "g",
      raciones: [{ cantidad: 120, comidas: ["almuerzo"] }],
    },
    creadoEn: en("10:00", "2026-01-01"),
  };

  let repo: RepositorioPatoteca;

  beforeEach(() => {
    const almacen = crearAlmacenMemoria();
    almacen.escribir(CLAVE_ALMACEN, {
      hoy: DIA,
      perros: [MAIA],
      estadiasJardin: [estadia({ estado: "presente", inicioReal: en("09:00") })],
    } as DatosPatoteca);
    repo = crearRepositorioLocal({ almacen });
  });

  const marca = (
    resultado: "comio" | "comio_parte" | "no_comio" | "pendiente",
    extra: { fraccion?: number; autorStaff?: string } = {},
    hora = "13:10",
  ) =>
    marcarComida(
      repo,
      {
        perroId: MAIA.id,
        fecha: DIA,
        comida: "almuerzo",
        resultado,
        autorStaff: "Cata",
        autorId: "staff:cata",
        ...extra,
      },
      en(hora),
    );

  const elPlato = async () =>
    (await cargarComidasDelDia(repo, DIA, en("14:00"))).comidas[1].platos[0];

  it("sin marcar, el plato no trae nada y se puede marcar", async () => {
    const dia = await cargarComidasDelDia(repo, DIA, en("12:00"));
    expect(dia.sePuedeMarcar).toBe(true);
    expect(dia.comidas[1].platos[0].registro).toBeUndefined();
  });

  it("comió: queda anotado con quién y cuándo", async () => {
    await marca("comio");
    expect((await elPlato()).registro).toMatchObject({
      resultado: "comio",
      autorStaff: "Cata",
      autorId: "staff:cata",
      marcadoEn: en("13:10"),
    });
  });

  it("no comió y queda pendiente: aparece como tarea", async () => {
    await marca("pendiente");
    const dia = await cargarComidasDelDia(repo, DIA, en("14:00"));
    expect(comidasPendientes(dia).map((p) => p.plato.perro.nombre)).toEqual(["Maia"]);
  });

  it("comió solo una parte: guarda cuánta", async () => {
    await marca("comio_parte", { fraccion: 0.5 });
    expect((await elPlato()).registro).toMatchObject({
      resultado: "comio_parte",
      fraccion: 0.5,
    });
  });

  it("'una parte' sin decir cuánta no se guarda", async () => {
    await expect(marca("comio_parte")).rejects.toThrow(ComidaRechazada);
    expect(await repo.registrosDeComidas.listar()).toEqual([]);
  });

  it("marcar de nuevo corrige el mismo registro, firmado por quien lo cerró", async () => {
    // Quedó pendiente al almuerzo, y a las tres el otro turno logró que comiera.
    await marca("pendiente");
    await marca("comio", { autorStaff: "Jorge" }, "15:00");

    const registros = await repo.registrosDeComidas.listar();
    expect(registros).toHaveLength(1);
    expect(registros[0]).toMatchObject({
      resultado: "comio",
      autorStaff: "Jorge",
      marcadoEn: en("15:00"),
    });
    const dia = await cargarComidasDelDia(repo, DIA, en("15:30"));
    expect(comidasPendientes(dia)).toEqual([]);
  });

  it("al dejar de ser 'una parte' la fracción se va", async () => {
    await marca("comio_parte", { fraccion: 0.25 });
    await marca("comio");
    expect((await elPlato()).registro?.fraccion).toBeUndefined();
  });

  it("cada comida de cada día lleva su propio registro", async () => {
    await marca("comio");
    await marcarComida(repo, {
      perroId: MAIA.id,
      fecha: "2026-06-16",
      comida: "almuerzo",
      resultado: "no_comio",
      autorStaff: "Cata",
    });
    expect(await repo.registrosDeComidas.listar()).toHaveLength(2);
    expect((await elPlato()).registro?.resultado).toBe("comio");
  });

  it("si lo marcado no se puede leer, la lista de qué servir sale igual", async () => {
    // En la nube, antes de que corra la migración de la tabla.
    const sinTabla = {
      ...repo,
      registrosDeComidas: {
        ...repo.registrosDeComidas,
        porFecha: () => Promise.reject(new Error("relation does not exist")),
      },
    } as RepositorioPatoteca;

    const dia = await cargarComidasDelDia(sinTabla, DIA, en("12:00"));
    expect(dia.sePuedeMarcar).toBe(false);
    expect(dia.comidas[1].platos.map((p) => p.queServir)).toEqual(["Hill's · 120 g"]);
  });
});
