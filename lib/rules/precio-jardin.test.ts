import { describe, expect, it } from "vitest";
import { instanteEnHora } from "@/lib/utils/fecha";
import {
  calcularDevolucionJardin,
  calcularPrecioJardin,
  calcularRecargoFueraDeHorario,
  clasificarJornada,
  recotizarJardin,
  totalDelDiaSinRecargo,
} from "./precio-jardin";

const DIA = "2026-06-15";
const en = (hora: string) => instanteEnHora(DIA, hora);

describe("clasificarJornada", () => {
  it("bajo 4 horas es jornada corta", () => {
    expect(clasificarJornada(en("08:00"), en("11:30"))).toBe("corta");
  });

  it("4 horas justas ya son jornada media", () => {
    expect(clasificarJornada(en("08:00"), en("12:00"))).toBe("media");
  });

  it("8 horas justas siguen siendo jornada media", () => {
    expect(clasificarJornada(en("08:00"), en("16:00"))).toBe("media");
  });

  it("un minuto más de 8 horas es jornada larga", () => {
    expect(clasificarJornada(en("08:00"), en("16:01"))).toBe("larga");
  });
});

describe("calcularPrecioJardin", () => {
  it("cobra $10.000 la jornada corta", () => {
    const c = calcularPrecioJardin({
      inicio: en("08:00"),
      fin: en("11:30"),
      origen: "dia_suelto",
    });
    expect(c.total).toBe(10_000);
  });

  it("cobra $16.000 la jornada media", () => {
    const c = calcularPrecioJardin({
      inicio: en("08:00"),
      fin: en("14:00"),
      origen: "dia_suelto",
    });
    expect(c.total).toBe(16_000);
  });

  it("cobra $18.000 la jornada larga", () => {
    const c = calcularPrecioJardin({
      inicio: en("08:00"),
      fin: en("17:00"),
      origen: "dia_suelto",
    });
    expect(c.total).toBe(18_000);
  });

  it("con plan la jornada no se cobra: consume un día del pack", () => {
    const c = calcularPrecioJardin({
      inicio: en("08:00"),
      fin: en("17:00"),
      origen: "plan",
    });
    expect(c.total).toBe(0);
    expect(c.lineas[0].detalle).toContain("1 día del pack");
  });

  it("el día de prueba cuesta $10.000", () => {
    const c = calcularPrecioJardin({
      inicio: en("09:00"),
      fin: en("13:00"),
      origen: "dia_de_prueba",
    });
    expect(c.total).toBe(10_000);
  });

  it("el segundo perro tiene 20% en el día suelto", () => {
    const c = calcularPrecioJardin({
      inicio: en("08:00"),
      fin: en("17:00"),
      origen: "dia_suelto",
      indicePerro: 1,
    });
    expect(c.total).toBe(14_400);
  });
});

describe("retiro tarde", () => {
  const conPlan = (fin: string) =>
    calcularRecargoFueraDeHorario(en("08:00"), en(fin), "plan");
  const suelto = (fin: string) =>
    calcularRecargoFueraDeHorario(en("08:00"), en(fin), "dia_suelto");

  it("retirar antes del cierre no tiene recargo, venga con lo que venga", () => {
    expect(conPlan("18:30").monto).toBe(0);
    expect(suelto("18:30").monto).toBe(0);
    expect(
      calcularRecargoFueraDeHorario(en("08:00"), en("18:30"), "dia_de_prueba").monto,
    ).toBe(0);
  });

  it("con plan no hay gracia: un minuto después del cierre ya es un bloque", () => {
    // La dueña prefiere ver cada retiro tarde y perdonarlo ella. Justo al
    // cierre todavía no se pasó de nada.
    expect(conPlan("19:00").monto).toBe(0);
    expect(conPlan("19:01")).toMatchObject({ monto: 500, bloques: 1 });
  });

  it("con plan se cobra cada bloque de 30 minutos, o fracción", () => {
    expect(conPlan("19:30").monto).toBe(500);
    expect(conPlan("19:31").monto).toBe(1_000);
    expect(conPlan("20:10").monto).toBe(1_500);
    // Hasta el fin de la atención son cuatro bloques, y ni uno más.
    expect(conPlan("21:00")).toMatchObject({
      monto: 2_000,
      bloques: 4,
      despuesDeAtencion: false,
    });
  });

  it("con plan, pasadas las 21:00 se suma el cargo fijo", () => {
    expect(conPlan("21:01")).toMatchObject({
      monto: 7_000,
      bloques: 4,
      despuesDeAtencion: true,
    });
    // De ahí en adelante no hay más bloques: manda el cargo fijo.
    expect(conPlan("23:30").monto).toBe(7_000);
  });

  it("el día suelto no paga nada entre las 19:00 y las 21:00", () => {
    expect(suelto("19:20").monto).toBe(0);
    expect(suelto("20:59").monto).toBe(0);
    expect(suelto("21:00").monto).toBe(0);
  });

  it("el día suelto paga solo el cargo fijo, pasadas las 21:00", () => {
    expect(suelto("21:01")).toMatchObject({
      monto: 5_000,
      bloques: 0,
      despuesDeAtencion: true,
    });
    expect(suelto("23:30").monto).toBe(5_000);
  });

  it("el día de prueba se cobra como el día suelto", () => {
    const prueba = (fin: string) =>
      calcularRecargoFueraDeHorario(en("10:00"), en(fin), "dia_de_prueba").monto;
    expect(prueba("20:30")).toBe(0);
    expect(prueba("21:15")).toBe(5_000);
  });

  it("dice cuánto se atrasó y desde qué hora, para avisarle al cuidador", () => {
    expect(conPlan("19:40")).toMatchObject({ minutosDeAtraso: 40, desde: "19:00" });
    expect(suelto("21:40")).toMatchObject({ minutosDeAtraso: 40, desde: "21:00" });
    // Sin recargo no hay atraso que avisar, aunque sean las ocho de la noche.
    expect(suelto("20:00").minutosDeAtraso).toBe(0);
  });

  it("se suma al día suelto recién pasadas las 21:00", () => {
    const antes = calcularPrecioJardin({
      inicio: en("07:30"),
      fin: en("19:20"),
      origen: "dia_suelto",
    });
    expect(antes.total).toBe(18_000);

    const despues = calcularPrecioJardin({
      inicio: en("07:30"),
      fin: en("21:20"),
      origen: "dia_suelto",
    });
    expect(despues.total).toBe(23_000);
  });

  it("el plan cubre el día, no que lo retiren tarde", () => {
    const c = calcularPrecioJardin({
      inicio: en("07:30"),
      fin: en("20:30"),
      origen: "plan",
    });
    expect(c.total).toBe(1_500);
  });
});

describe("cancelar un día de jardín", () => {
  const llegada = instanteEnHora("2026-06-15", "08:00");

  it("con 24 horas o más de aviso no se cobra", () => {
    const r = calcularDevolucionJardin(
      llegada,
      instanteEnHora("2026-06-14", "08:00"),
    );
    expect(r.devuelve).toBe(true);
    expect(r.horasDeAviso).toBe(24);
  });

  it("el corte es inclusivo: justo 24 horas devuelve", () => {
    // Un umbral exclusivo haría que cancelar "con un día de aviso" fallara
    // por segundos, que es la clase de regla que nadie entiende cuando le
    // pasa.
    const r = calcularDevolucionJardin(
      llegada,
      instanteEnHora("2026-06-14", "08:00"),
    );
    expect(r.devuelve).toBe(true);
  });

  it("con menos de 24 horas el día se pierde", () => {
    const r = calcularDevolucionJardin(
      llegada,
      instanteEnHora("2026-06-14", "20:00"),
    );
    expect(r.devuelve).toBe(false);
    expect(r.motivo).toContain("se cobra completo");
  });

  it("si el día ya empezó lo dice con esas palabras", () => {
    const r = calcularDevolucionJardin(
      llegada,
      instanteEnHora("2026-06-15", "10:00"),
    );
    expect(r.devuelve).toBe(false);
    expect(r.motivo).toBe("El día ya empezó: se cobra completo.");
  });

  it("el motivo dice cuántas horas de aviso hubo", () => {
    // "No se devuelve" sin el número deja al dueño sin saber por cuánto no
    // alcanzó, que es justo lo que quiere saber para la próxima vez.
    const r = calcularDevolucionJardin(
      llegada,
      instanteEnHora("2026-06-14", "12:00"),
    );
    expect(r.motivo).toContain("20 h de aviso");
  });
});

describe("el retiro todavía no ocurre", () => {
  it("una hora de retiro estimada no tiene recargo", () => {
    // El perro que entra sin reserva a las 20:48, con retiro estimado a las
    // 22:00: nadie se lo llevó tarde todavía.
    const estimada = calcularPrecioJardin({
      inicio: en("20:48"),
      fin: en("22:00"),
      origen: "dia_suelto",
      retiroEstimado: true,
    });
    expect(estimada.lineas).toHaveLength(1);
    expect(estimada.total).toBe(10_000);
  });

  it("con el retiro real, el recargo vuelve al desglose", () => {
    const estimada = calcularPrecioJardin({
      inicio: en("15:00"),
      fin: en("21:30"),
      origen: "dia_suelto",
      retiroEstimado: true,
    });
    expect(estimada.total).toBe(16_000);

    const real = calcularPrecioJardin({
      inicio: en("15:00"),
      fin: en("21:30"),
      origen: "dia_suelto",
    });
    expect(real.total).toBe(21_000);
  });
});

describe("el que llegó con el jardín cerrado no tiene retiro tarde", () => {
  it("paga las horas que estuvo, sin recargo por hora", () => {
    // Llegó a las 20:48 y se fue a las 22:00: es un día corto y nada más.
    // El retiro tarde es del que vino en horario y se quedó.
    const visita = calcularPrecioJardin({
      inicio: en("20:48"),
      fin: en("22:00"),
      origen: "dia_suelto",
    });
    expect(visita.lineas).toHaveLength(1);
    expect(visita.total).toBe(10_000);
    expect(
      calcularRecargoFueraDeHorario(en("20:48"), en("22:00"), "dia_suelto").monto,
    ).toBe(0);
  });

  it("llegar justo al cierre ya es llegar con el jardín cerrado", () => {
    expect(
      calcularRecargoFueraDeHorario(en("19:00"), en("21:30"), "dia_suelto").monto,
    ).toBe(0);
    // Tampoco con plan: no vino en el horario que el plan cubre.
    expect(
      calcularRecargoFueraDeHorario(en("19:00"), en("21:30"), "plan").monto,
    ).toBe(0);
  });

  it("un minuto antes del cierre todavía vino en horario", () => {
    expect(
      calcularRecargoFueraDeHorario(en("18:59"), en("21:30"), "dia_suelto").monto,
    ).toBe(5_000);
    expect(
      calcularRecargoFueraDeHorario(en("18:59"), en("21:30"), "plan").monto,
    ).toBe(7_000);
  });
});

describe("recotizarJardin", () => {
  it("cambia el tramo con las horas nuevas", () => {
    const estimada = calcularPrecioJardin({
      inicio: en("20:48"),
      fin: en("22:00"),
      origen: "dia_suelto",
      retiroEstimado: true,
    });
    const corregida = recotizarJardin(estimada, {
      inicio: en("15:00"),
      fin: en("21:30"),
      origen: "dia_suelto",
    });
    // 6 h 30 min: tramo medio, y el cargo fijo por irse pasadas las 21:00.
    expect(corregida.lineas.map((l) => l.monto)).toEqual([16_000, 5_000]);
  });

  it("conserva el descuento de segundo perro", () => {
    const segundo = calcularPrecioJardin({
      inicio: en("09:00"),
      fin: en("12:00"),
      origen: "dia_suelto",
      indicePerro: 1,
    });
    expect(segundo.total).toBe(8_000);

    const alRetiro = recotizarJardin(segundo, {
      inicio: en("09:00"),
      fin: en("18:30"),
      origen: "dia_suelto",
    });
    expect(alRetiro.descuentos).toHaveLength(1);
    expect(alRetiro.total).toBe(14_400);
  });

  it("sin desglose anterior cotiza sin descuentos", () => {
    const nueva = recotizarJardin(undefined, {
      inicio: en("09:00"),
      fin: en("12:00"),
      origen: "dia_suelto",
    });
    expect(nueva.total).toBe(10_000);
  });
});

describe("totalDelDiaSinRecargo", () => {
  it("separa el día del retiro tarde", () => {
    const cerrada = calcularPrecioJardin({
      inicio: en("15:00"),
      fin: en("21:30"),
      origen: "dia_suelto",
    });
    expect(cerrada.total).toBe(21_000);
    expect(totalDelDiaSinRecargo(cerrada)).toBe(16_000);
  });

  it("sin recargo es el total tal cual", () => {
    const aLaHora = calcularPrecioJardin({
      inicio: en("09:00"),
      fin: en("18:00"),
      origen: "dia_suelto",
    });
    expect(totalDelDiaSinRecargo(aLaHora)).toBe(aLaHora.total);
  });

  it("el descuento se aplica sobre el día, no sobre el recargo", () => {
    const segundo = calcularPrecioJardin({
      inicio: en("15:00"),
      fin: en("21:30"),
      origen: "dia_suelto",
      indicePerro: 1,
    });
    expect(totalDelDiaSinRecargo(segundo)).toBe(12_800);
  });

  it("con plan el día vale cero aunque haya recargo", () => {
    const conPlan = calcularPrecioJardin({
      inicio: en("09:00"),
      fin: en("20:55"),
      origen: "plan",
    });
    expect(conPlan.total).toBe(2_000);
    expect(totalDelDiaSinRecargo(conPlan)).toBe(0);
  });
});
