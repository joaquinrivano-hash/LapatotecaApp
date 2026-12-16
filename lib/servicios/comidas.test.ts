import { describe, expect, it } from "vitest";
import { instanteEnHora } from "@/lib/utils/fecha";
import type { EstadiaJardin, ReservaHotel } from "@/lib/types";
import { visitasDelDia } from "./comidas";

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
