import { describe, expect, it } from "vitest";
import { NEGOCIO } from "@/lib/config/negocio";
import { PRECIOS } from "@/lib/config/precios";
import { instanteEnHora } from "@/lib/utils/fecha";
import type { Pago } from "@/lib/types";
import {
  abonoCobrado,
  calcularAbono,
  calcularDevolucion,
  calcularPrecioHotel,
  cotizarSalidaHotel,
  descuentoPorDuracion,
  desglosarEstadiaHotel,
  recotizarHotel,
  saldoHotel,
} from "./precio-hotel";

// Junio: fuera del horario de verano chileno, para que los tests no dependan
// del cambio de hora.
const en = (dia: string, hora: string) => instanteEnHora(`2026-06-${dia}`, hora);

describe("desglosarEstadiaHotel", () => {
  it("cuenta bloques completos de 24 h", () => {
    const d = desglosarEstadiaHotel(en("15", "10:00"), en("18", "10:00"));
    expect(d.bloques).toBe(3);
    expect(d.horasSobrantes).toBe(0);
    expect(d.horasExtraCobradas).toBe(0);
  });

  it("perdona las primeras 2 horas de atraso", () => {
    const d = desglosarEstadiaHotel(en("15", "10:00"), en("18", "12:00"));
    expect(d.horasSobrantes).toBe(2);
    expect(d.horasExtraCobradas).toBe(0);
  });

  it("cobra por hora iniciada apenas se pasa la tolerancia", () => {
    const d = desglosarEstadiaHotel(en("15", "10:00"), en("18", "12:01"));
    expect(d.horasExtraCobradas).toBe(1);
  });

  it("descuenta la tolerancia de las horas cobradas", () => {
    // 5 horas de atraso: se cobran 3.
    const d = desglosarEstadiaHotel(en("15", "10:00"), en("18", "15:00"));
    expect(d.horasSobrantes).toBe(5);
    expect(d.horasExtraCobradas).toBe(3);
  });
});

describe("calcularPrecioHotel", () => {
  it("cobra $24.000 por cada bloque de 24 h", () => {
    const c = calcularPrecioHotel({
      inicio: en("15", "10:00"),
      fin: en("18", "10:00"),
    });
    expect(c.total).toBe(72_000);
  });

  it("suma las horas extra después de la tolerancia", () => {
    const c = calcularPrecioHotel({
      inicio: en("15", "10:00"),
      fin: en("18", "15:00"),
    });
    expect(c.total).toBe(75_000);
    expect(c.lineas.map((l) => l.concepto)).toContain("Horas adicionales");
  });

  it("alargarse nunca cuesta más que reservar otra noche", () => {
    // 1 bloque + 23 h de atraso: el recargo tope (22 h) sigue bajo un bloque.
    const c = calcularPrecioHotel({
      inicio: en("15", "10:00"),
      fin: en("17", "09:00"),
    });
    const extra = c.lineas.find((l) => l.concepto === "Horas adicionales");
    expect(extra!.monto).toBeLessThan(PRECIOS.hotel.bloque24h);
  });

  it("cobra los paseos contratados", () => {
    const c = calcularPrecioHotel({
      inicio: en("15", "10:00"),
      fin: en("18", "10:00"),
      paseosContratados: 2,
    });
    expect(c.total).toBe(80_000);
  });

  it("los paseos de 15 y de 30 van en líneas separadas", () => {
    const c = calcularPrecioHotel({
      inicio: en("15", "10:00"),
      fin: en("18", "10:00"),
      paseosContratados: 2,
      paseosCortosContratados: 1,
    });

    // Juntos en una sola línea, "3 paseos $11.000" no se puede comprobar
    // mirándolo.
    const lineas = c.lineas.filter((l) => l.concepto !== "Alojamiento");
    expect(lineas).toHaveLength(2);
    expect(lineas.map((l) => l.monto)).toEqual([
      PRECIOS.hotel.paseoCorto,
      2 * PRECIOS.hotel.paseo,
    ]);
    expect(lineas[0].detalle).toContain("15 min");
    expect(lineas[1].detalle).toContain("30 min");
  });

  it("cada tres paseos entra la promo del folleto, igual que el paseo suelto", () => {
    // 3 noches = 72.000; 3 de media hora = 10.000 y no 12.000; 4 de 15 min
    // = un pack de 5.000 más uno suelto de 2.000.
    const c = calcularPrecioHotel({
      inicio: en("15", "10:00"),
      fin: en("18", "10:00"),
      paseosContratados: 3,
      paseosCortosContratados: 4,
    });
    expect(c.total).toBe(
      72_000 +
        PRECIOS.paseoPack3[30] +
        PRECIOS.paseoPack3[15] +
        PRECIOS.paseo[15],
    );
    // El ahorro va escrito, que es lo que hace pedir tres en vez de dos.
    expect(c.lineas.some((l) => l.detalle?.includes("ahorras $2.000"))).toBe(
      true,
    );
  });

  it("el plan de jardín no descuenta el hotel", () => {
    // Antes sumaba un 10%; el folleto no lo da (11-11-2026). Lo único que
    // queda en la cascada es la duración y el segundo perro.
    const c = calcularPrecioHotel({
      inicio: en("15", "10:00"),
      fin: en("18", "10:00"),
    });
    expect(c.descuentos).toEqual([]);
    expect(c.total).toBe(72_000);
  });

  it("calcula el abono al reservar", () => {
    const c = calcularPrecioHotel({
      inicio: en("15", "10:00"),
      fin: en("18", "10:00"),
    });
    // Derivado de la config a propósito: el día que cambie la fracción, este
    // test tiene que seguir probando la regla y no el número de ayer.
    expect(c.abono).toBe(c.total * NEGOCIO.hotel.fraccionAbono);
  });

  it("una estadía de pocas horas paga igual una noche completa", () => {
    const c = calcularPrecioHotel({
      inicio: en("15", "10:00"),
      fin: en("15", "13:00"),
    });
    expect(c.total).toBe(24_000);
    expect(c.lineas.map((l) => l.concepto)).not.toContain("Horas adicionales");
  });

  it("dentro del primer bloque la tolerancia no inventa horas extra", () => {
    // 25 h: un bloque más una hora, que cae dentro de la tolerancia.
    const c = calcularPrecioHotel({
      inicio: en("15", "10:00"),
      fin: en("16", "11:00"),
    });
    expect(c.total).toBe(24_000);
  });

  it("pasado el primer bloque y la tolerancia, cobra las horas", () => {
    const c = calcularPrecioHotel({
      inicio: en("15", "10:00"),
      fin: en("16", "13:00"),
    });
    expect(c.total).toBe(25_000);
  });
});

describe("descuentos por duración", () => {
  it("6 noches todavía no alcanzan", () => {
    expect(descuentoPorDuracion(6)).toBeNull();
    const c = calcularPrecioHotel({
      inicio: en("01", "10:00"),
      fin: en("07", "10:00"),
    });
    expect(c.descuentos).toEqual([]);
    expect(c.total).toBe(144_000);
  });

  it("desde 7 noches descuenta 10%: el umbral es inclusivo", () => {
    const c = calcularPrecioHotel({
      inicio: en("01", "10:00"),
      fin: en("08", "10:00"),
    });
    expect(c.subtotal).toBe(168_000);
    expect(c.total).toBe(151_200);
  });

  it("desde 14 noches descuenta 15% y reemplaza al de 10%", () => {
    const c = calcularPrecioHotel({
      inicio: en("01", "10:00"),
      fin: en("15", "10:00"),
    });
    expect(c.descuentos).toHaveLength(1);
    expect(c.subtotal).toBe(336_000);
    expect(c.total).toBe(285_600);
  });


  it("el segundo perro encadena su 20% sobre el precio ya descontado", () => {
    // 15 noches = 360.000 → -15% = 306.000 → -20% = 244.800
    const c = calcularPrecioHotel({
      inicio: en("01", "10:00"),
      fin: en("16", "10:00"),
      indicePerro: 1,
    });
    expect(c.descuentos.map((d) => d.monto)).toEqual([54_000, 61_200]);
    expect(c.total).toBe(244_800);
  });
});

describe("calcularAbono", () => {
  it("es la fracción configurada, redondeada al peso", () => {
    const fraccion = NEGOCIO.hotel.fraccionAbono;
    expect(calcularAbono(75_000)).toBe(75_000 * fraccion);
    // El redondeo al peso es lo que se prueba acá: sin él quedarían
    // decimales en un monto en pesos chilenos.
    expect(calcularAbono(13_333)).toBe(Math.round(13_333 * fraccion));
  });
});

describe("calcularDevolucion", () => {
  it("devuelve el abono completo con 48 h o más de aviso", () => {
    const r = calcularDevolucion(en("20", "10:00"), en("18", "10:00"), 21_600);
    expect(r.devuelve).toBe(true);
    expect(r.monto).toBe(21_600);
  });

  it("48 horas justas alcanzan", () => {
    const r = calcularDevolucion(en("20", "10:00"), en("18", "10:00"), 10_000);
    expect(r.horasDeAviso).toBe(48);
    expect(r.devuelve).toBe(true);
  });

  it("no devuelve nada con menos de 48 h", () => {
    const r = calcularDevolucion(en("20", "10:00"), en("19", "10:00"), 21_600);
    expect(r.devuelve).toBe(false);
    expect(r.monto).toBe(0);
  });

  it("tampoco devuelve si la estadía ya empezó", () => {
    const r = calcularDevolucion(en("20", "10:00"), en("21", "10:00"), 21_600);
    expect(r.devuelve).toBe(false);
    expect(r.motivo).toContain("ya había empezado");
  });
});

describe("recotizarHotel: el retiro con las horas de verdad", () => {
  it("el abono sigue siendo el que se acordó al reservar", () => {
    // Reservó una noche (abono 12.000) y se quedó dos. La primera versión
    // devolvía acá la mitad del total real, 24.000, y el saldo se calculaba
    // contra un abono que nadie había pagado.
    const reservada = calcularPrecioHotel({
      inicio: en("15", "10:00"),
      fin: en("16", "10:00"),
    });
    const real = recotizarHotel(reservada, {
      inicio: en("15", "10:00"),
      fin: en("17", "10:00"),
    });

    expect(real.total).toBe(48_000);
    expect(real.abono).toBe(12_000);
  });

  it("conserva el descuento de segundo perro", () => {
    const reservada = calcularPrecioHotel({
      inicio: en("15", "10:00"),
      fin: en("17", "10:00"),
      indicePerro: 1,
    });
    expect(reservada.total).toBe(38_400);

    // Se va 5 horas tarde: 3 horas adicionales, y el 20% sigue ahí.
    const real = recotizarHotel(reservada, {
      inicio: en("15", "10:00"),
      fin: en("17", "15:00"),
    });
    expect(real.descuentos.map((d) => d.concepto)).toEqual([
      "Segundo perro del mismo dueño",
    ]);
    expect(real.total).toBe(51_000 * 0.8);
  });

  it("el descuento por duración sale de las noches reales: se gana", () => {
    // Reservó 6 noches, sin descuento, y se quedó 7.
    const reservada = calcularPrecioHotel({
      inicio: en("01", "10:00"),
      fin: en("07", "10:00"),
    });
    expect(reservada.descuentos).toEqual([]);

    const real = recotizarHotel(reservada, {
      inicio: en("01", "10:00"),
      fin: en("08", "10:00"),
    });
    expect(real.total).toBe(168_000 * 0.9);
  });

  it("y se pierde si se va antes, sin quedar repetido ni pegado", () => {
    const reservada = calcularPrecioHotel({
      inicio: en("01", "10:00"),
      fin: en("08", "10:00"),
      indicePerro: 1,
    });
    expect(reservada.descuentos).toHaveLength(2);

    const real = recotizarHotel(reservada, {
      inicio: en("01", "10:00"),
      fin: en("07", "10:00"),
    });
    // Seis noches: ya no hay duración, y el segundo perro queda solo.
    expect(real.descuentos.map((d) => d.porcentaje)).toEqual([0.2]);
    expect(real.total).toBe(144_000 * 0.8);
  });

  it("la cascada mantiene su orden: duración y después el segundo perro", () => {
    // El mismo ejemplo de las 15 noches, llegando por el retiro.
    const reservada = calcularPrecioHotel({
      inicio: en("01", "10:00"),
      fin: en("03", "10:00"),
      indicePerro: 1,
    });
    const real = recotizarHotel(reservada, {
      inicio: en("01", "10:00"),
      fin: en("16", "10:00"),
    });
    expect(real.descuentos.map((d) => d.monto)).toEqual([54_000, 61_200]);
    expect(real.total).toBe(244_800);
  });

  it("cobra los paseos de 15 minutos, que el retiro se saltaba", () => {
    const paseos = { paseosContratados: 1, paseosCortosContratados: 2 };
    const reservada = calcularPrecioHotel({
      inicio: en("15", "10:00"),
      fin: en("16", "10:00"),
      ...paseos,
    });
    const real = recotizarHotel(reservada, {
      inicio: en("15", "10:00"),
      fin: en("16", "10:00"),
      ...paseos,
    });
    expect(real.total).toBe(24_000 + PRECIOS.paseo[30] + 2 * PRECIOS.paseo[15]);
    expect(real).toEqual(reservada);
  });

  it("cotizar dos veces con las mismas horas da lo mismo", () => {
    // Es lo que deja corregir una hora las veces que haga falta.
    const reservada = calcularPrecioHotel({
      inicio: en("01", "10:00"),
      fin: en("08", "10:00"),
      indicePerro: 1,
    });
    const horas = { inicio: en("01", "10:00"), fin: en("09", "16:00") };
    const una = recotizarHotel(reservada, horas);
    expect(recotizarHotel(una, horas)).toEqual(una);
  });

  it("cotizarSalidaHotel usa la llegada real y todos los paseos", () => {
    const reservada = calcularPrecioHotel({
      inicio: en("15", "10:00"),
      fin: en("16", "10:00"),
      paseosCortosContratados: 1,
    });
    const real = cotizarSalidaHotel(
      {
        cotizacion: reservada,
        inicioProgramado: en("15", "10:00"),
        // Llegó la noche anterior: son dos noches.
        inicioReal: en("14", "10:00"),
        paseosContratados: 0,
        paseosCortosContratados: 1,
      },
      en("16", "10:00"),
    );
    expect(real.total).toBe(48_000 + PRECIOS.paseo[15]);
  });
});

describe("abonoCobrado: lo que el dueño pagó, no lo que dice la cotización", () => {
  const cobro = (sobrescribir: Partial<Pago> = {}): Pago => ({
    id: "pago-001",
    clienteId: "cli-001",
    concepto: "abono_hotel",
    referenciaId: "res-001",
    monto: 12_000,
    estado: "pagado",
    emitidoEn: en("01", "10:00"),
    ...sobrescribir,
  });

  /** Como quedaron las cerradas antes del arreglo: el abono pisado. */
  const pisada = {
    id: "res-001",
    cotizacion: {
      lineas: [],
      subtotal: 48_000,
      descuentos: [],
      total: 48_000,
      abono: 24_000,
    },
  };

  it("manda el cobro, aunque la cotización diga otra cosa", () => {
    expect(abonoCobrado(pisada, [cobro()])).toBe(12_000);
  });

  it("un abono todavía pendiente también cuenta: se debe por su cuenta", () => {
    // Restarlo es lo que evita cobrarlo dos veces, una como abono y otra
    // adentro del saldo.
    expect(abonoCobrado(pisada, [cobro({ estado: "pendiente" })])).toBe(12_000);
  });

  it("uno reembolsado no cuenta: esa plata volvió", () => {
    expect(abonoCobrado(pisada, [cobro({ estado: "reembolsado" })])).toBe(0);
  });

  it("no mira cobros de otra reserva ni de otro concepto", () => {
    const ajenos = [
      cobro({ id: "a", referenciaId: "res-002", monto: 99_000 }),
      cobro({ id: "b", concepto: "saldo_hotel", monto: 99_000 }),
    ];
    expect(abonoCobrado(pisada, [...ajenos, cobro()])).toBe(12_000);
  });

  it("sin ningún cobro a la vista, toma el de la cotización", () => {
    // Es el caso del cuidador, a quien la base no le muestra los abonos.
    expect(abonoCobrado(pisada, [])).toBe(24_000);
    expect(
      abonoCobrado({ id: "res-001", cotizacion: { ...pisada.cotizacion, abono: undefined } }, []),
    ).toBe(0);
  });
});

describe("saldoHotel", () => {
  it("es el total real menos el abono", () => {
    expect(saldoHotel(48_000, 12_000)).toBe(36_000);
  });

  it("nunca es negativo", () => {
    expect(saldoHotel(24_000, 36_000)).toBe(0);
  });
});
