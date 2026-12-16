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

describe("recargo fuera de horario", () => {
  it("retirar antes del cierre no tiene recargo", () => {
    expect(calcularRecargoFueraDeHorario(en("08:00"), en("18:30")).monto).toBe(0);
  });

  it("los primeros 15 minutos son de gracia", () => {
    expect(calcularRecargoFueraDeHorario(en("08:00"), en("19:10")).monto).toBe(0);
    expect(calcularRecargoFueraDeHorario(en("08:00"), en("19:15")).monto).toBe(0);
  });

  it("pasada la gracia se cobra la hora iniciada completa", () => {
    const r = calcularRecargoFueraDeHorario(en("08:00"), en("19:20"));
    expect(r.horas).toBe(1);
    expect(r.monto).toBe(1_000);
  });

  it("cuenta cada hora iniciada después del cierre", () => {
    expect(calcularRecargoFueraDeHorario(en("08:00"), en("20:30")).monto).toBe(
      2_000,
    );
    expect(calcularRecargoFueraDeHorario(en("08:00"), en("21:00")).monto).toBe(
      2_000,
    );
    expect(calcularRecargoFueraDeHorario(en("08:00"), en("21:05")).monto).toBe(
      3_000,
    );
  });

  it("se suma al día suelto", () => {
    const c = calcularPrecioJardin({
      inicio: en("07:30"),
      fin: en("19:20"),
      origen: "dia_suelto",
    });
    expect(c.total).toBe(19_000);
  });

  it("el plan cubre el día, no que lo retiren tarde", () => {
    const c = calcularPrecioJardin({
      inicio: en("07:30"),
      fin: en("20:30"),
      origen: "plan",
    });
    expect(c.total).toBe(2_000);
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
      fin: en("20:55"),
      origen: "dia_suelto",
      retiroEstimado: true,
    });
    expect(estimada.total).toBe(16_000);

    const real = calcularPrecioJardin({
      inicio: en("15:00"),
      fin: en("20:55"),
      origen: "dia_suelto",
    });
    expect(real.total).toBe(18_000);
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
    expect(calcularRecargoFueraDeHorario(en("20:48"), en("22:00")).monto).toBe(0);
  });

  it("llegar justo al cierre ya es llegar con el jardín cerrado", () => {
    expect(calcularRecargoFueraDeHorario(en("19:00"), en("21:30")).monto).toBe(0);
  });

  it("un minuto antes del cierre todavía vino en horario", () => {
    expect(calcularRecargoFueraDeHorario(en("18:59"), en("21:30")).monto).toBe(
      3_000,
    );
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
      fin: en("20:55"),
      origen: "dia_suelto",
    });
    // 5 h 55 min: tramo medio, y dos horas iniciadas después del cierre.
    expect(corregida.lineas.map((l) => l.monto)).toEqual([16_000, 2_000]);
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
      fin: en("20:55"),
      origen: "dia_suelto",
    });
    expect(cerrada.total).toBe(18_000);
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
      fin: en("20:55"),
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
