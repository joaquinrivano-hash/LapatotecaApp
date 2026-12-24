import { describe, expect, it } from "vitest";
import { PRECIOS } from "@/lib/config/precios";
import { generarSeed } from "@/lib/data/seed";
import { generarSeedDeCasos } from "@/lib/data/seed-casos";
import { instanteEnHora } from "@/lib/utils/fecha";
import type {
  EstadiaJardin,
  Pago,
  PlanComprado,
  ReservaHotel,
  ServicioAgendado,
} from "@/lib/types";
import {
  detalleDeCobro,
  totalMostrado,
  type ContextoDeCobros,
} from "./detalle-cobro";

const DIA = "2026-12-15";
const en = (hora: string, dia = DIA) => instanteEnHora(dia, hora);

const VACIO: ContextoDeCobros = {
  perros: [{ id: "maia", nombre: "Maia" }],
  estadias: [],
  reservas: [],
  servicios: [],
  planes: [],
  ordenes: [],
  cuentas: [],
  pagos: [],
};

const pago = (datos: Partial<Pago>): Pago => ({
  id: "pago-1",
  clienteId: "cli-1",
  concepto: "dia_suelto",
  monto: 0,
  estado: "pendiente",
  emitidoEn: en("19:00"),
  ...datos,
});

const estadia = (datos: Partial<EstadiaJardin> = {}): EstadiaJardin => ({
  id: "est-1",
  clienteId: "cli-1",
  perroId: "maia",
  fecha: DIA,
  inicioProgramado: en("09:00"),
  finProgramado: en("18:00"),
  origen: "dia_suelto",
  estado: "finalizada",
  creadaEn: en("08:00"),
  ...datos,
});

const reserva = (datos: Partial<ReservaHotel> = {}): ReservaHotel =>
  ({
    id: "res-1",
    clienteId: "cli-1",
    perroId: "maia",
    inicioProgramado: en("10:00"),
    finProgramado: en("10:00", "2026-12-16"),
    estado: "finalizada",
    paseosContratados: 0,
    cotizacion: {
      lineas: [{ concepto: "1 noche", monto: 24_000 }],
      subtotal: 24_000,
      descuentos: [],
      total: 24_000,
      abono: 12_000,
    },
    creadaEn: en("08:00"),
    ...datos,
  }) as ReservaHotel;

describe("detalleDeCobro", () => {
  it("el día de jardín dice de quién fue, cuándo estuvo y cuánto valió", () => {
    const d = detalleDeCobro(
      pago({ concepto: "dia_suelto", referenciaId: "est-1", monto: 18_000 }),
      {
        ...VACIO,
        estadias: [
          estadia({
            inicioReal: en("09:10"),
            finReal: en("18:05"),
            cotizacion: {
              lineas: [
                { concepto: "Jardín", detalle: "Más de 8 h", monto: 18_000 },
              ],
              subtotal: 18_000,
              descuentos: [],
              total: 18_000,
            },
          }),
        ],
      },
    );
    expect(d.titulo).toBe("Día de jardín de Maia");
    expect(d.cuando).toBe(
      "Martes 15 de diciembre · llegó a las 09:10 y se fue a las 18:05",
    );
    expect(d.lineas).toEqual([
      { concepto: "Jardín", detalle: "Más de 8 h", monto: 18_000 },
    ]);
    expect(d.subtotal).toBeUndefined();
  });

  it("el día no arrastra el retiro tarde: ese es otro cobro", () => {
    const d = detalleDeCobro(
      pago({ concepto: "dia_suelto", referenciaId: "est-1", monto: 18_000 }),
      {
        ...VACIO,
        estadias: [
          estadia({
            cotizacion: {
              lineas: [
                { concepto: "Jardín", monto: 18_000 },
                { concepto: "Fuera de horario", monto: 5_000 },
              ],
              subtotal: 23_000,
              descuentos: [],
              total: 23_000,
            },
          }),
        ],
      },
    );
    expect(d.lineas.map((l) => l.concepto)).toEqual(["Jardín"]);
    expect(totalMostrado(d)).toBe(18_000);
  });

  it("el día cancelado tarde explica por qué se cobra igual", () => {
    const d = detalleDeCobro(
      pago({ concepto: "dia_suelto", referenciaId: "est-1", monto: 18_000 }),
      { ...VACIO, estadias: [estadia({ estado: "cancelada" })] },
    );
    expect(d.notas[0]).toContain("menos de 24 horas");
  });

  it("el día cancelado a tiempo no dice que se cobra: se devuelve", () => {
    const d = detalleDeCobro(
      pago({
        concepto: "dia_suelto",
        referenciaId: "est-1",
        monto: 18_000,
        estado: "reembolsado",
      }),
      { ...VACIO, estadias: [estadia({ estado: "cancelada" })] },
    );
    expect(d.notas).toEqual([
      "Lo cancelaste a tiempo, así que este día no se cobra.",
      "Te lo vamos a devolver por transferencia.",
    ]);
  });

  it("el abono muestra la estadía entera y lo que queda para el retiro", () => {
    const d = detalleDeCobro(
      pago({ concepto: "abono_hotel", referenciaId: "res-1", monto: 12_000 }),
      { ...VACIO, reservas: [reserva()] },
    );
    expect(d.subtotal).toEqual({
      etiqueta: "Total de la estadía",
      monto: 24_000,
    });
    expect(d.ajustes).toEqual([
      { concepto: "Queda para pagar al retiro", monto: -12_000 },
    ]);
    expect(totalMostrado(d)).toBe(12_000);
  });

  it("el saldo resta el abono que se cobró, no el de la cotización", () => {
    // Reservó una noche y se quedó dos: la cotización ya es la real.
    const dosNoches = reserva({
      inicioReal: en("10:00"),
      finReal: en("10:30", "2026-12-17"),
      cotizacion: {
        lineas: [{ concepto: "2 noches", monto: 48_000 }],
        subtotal: 48_000,
        descuentos: [],
        total: 48_000,
        abono: 12_000,
      },
    });
    const abono = pago({
      id: "abono",
      concepto: "abono_hotel",
      referenciaId: "res-1",
      monto: 12_000,
      estado: "pagado",
    });
    const d = detalleDeCobro(
      pago({ concepto: "saldo_hotel", referenciaId: "res-1", monto: 36_000 }),
      { ...VACIO, reservas: [dosNoches], pagos: [abono] },
    );
    expect(d.cuando).toBe(
      "Del 15 de diciembre a las 10:00 al 17 de diciembre a las 10:30",
    );
    expect(d.ajustes).toEqual([{ concepto: "Abono al reservar", monto: -12_000 }]);
    expect(totalMostrado(d)).toBe(36_000);

    // Y el abono de esa misma reserva ya no puede mostrar la estadía: no es
    // la mitad de lo que terminó siendo.
    const delAbono = detalleDeCobro(abono, {
      ...VACIO,
      reservas: [dosNoches],
      pagos: [abono],
    });
    expect(totalMostrado(delAbono)).toBe(12_000);
  });

  it("la noche sin reserva no tiene abono que restar", () => {
    const sinAbono = reserva({
      cotizacion: {
        lineas: [{ concepto: "1 noche", monto: 24_000 }],
        subtotal: 24_000,
        descuentos: [],
        total: 24_000,
        abono: 0,
      },
    });
    const d = detalleDeCobro(
      pago({ concepto: "saldo_hotel", referenciaId: "res-1", monto: 24_000 }),
      { ...VACIO, reservas: [sinAbono] },
    );
    expect(d.ajustes).toEqual([]);
    expect(d.notas[0]).toContain("sin reserva");
  });

  it("el retiro tarde con plan se explica bloque por bloque", () => {
    const d = detalleDeCobro(
      pago({ concepto: "recargo_jardin", referenciaId: "est-1", monto: 7_000 }),
      {
        ...VACIO,
        estadias: [
          estadia({
            origen: "plan",
            inicioReal: en("09:00"),
            finReal: en("21:20"),
          }),
        ],
      },
    );
    expect(d.cuando).toBe("Martes 15 de diciembre · lo retiraron a las 21:20");
    expect(d.lineas.map((l) => l.monto)).toEqual([
      4 * PRECIOS.jardin.recargoPlanPorBloque,
      PRECIOS.jardin.recargoDespuesDeAtencion,
    ]);
    expect(totalMostrado(d)).toBe(7_000);
  });

  it("un retiro tarde cobrado con la regla de antes no inventa la cuenta", () => {
    // $1.000 por hora era la regla hasta el 16-12: con la de hoy da otro
    // número, así que se muestra lo que se cobró y la hora.
    const d = detalleDeCobro(
      pago({ concepto: "recargo_jardin", referenciaId: "est-1", monto: 2_000 }),
      {
        ...VACIO,
        estadias: [
          estadia({
            origen: "plan",
            inicioReal: en("09:00"),
            finReal: en("20:10"),
          }),
        ],
      },
    );
    expect(d.lineas).toEqual([
      { concepto: "Retiro después del cierre del jardín", monto: 2_000 },
    ]);
  });

  it("la llegada de noche dice el tramo en que cayó", () => {
    const d = detalleDeCobro(
      pago({
        concepto: "recargo_llegada_jardin",
        referenciaId: "est-1",
        monto: 8_000,
      }),
      { ...VACIO, estadias: [estadia({ inicioReal: en("22:10") })] },
    );
    expect(d.lineas[0].concepto).toBe("Llegada entre las 22:00 a 23:00");
    expect(d.cuando).toContain("llegó a las 22:10");
  });

  it("el servicio muestra la referencia y el ajuste cuando la casa confirma otro valor", () => {
    const servicio: ServicioAgendado = {
      id: "srv-1",
      clienteId: "cli-1",
      perroId: "maia",
      tipo: "traslado",
      fechaHora: en("13:00"),
      km: 4,
      estado: "agendado",
      cotizacion: {
        lineas: [{ concepto: "Traslado", detalle: "4 km", monto: 6_000 }],
        subtotal: 6_000,
        descuentos: [],
        total: 6_000,
      },
      creadoEn: en("08:00"),
    };
    const d = detalleDeCobro(
      pago({ concepto: "servicio", referenciaId: "srv-1", monto: 7_500 }),
      { ...VACIO, servicios: [servicio] },
    );
    expect(d.titulo).toBe("Traslado de Maia");
    expect(d.subtotal).toEqual({ etiqueta: "Valor de referencia", monto: 6_000 });
    expect(d.ajustes).toEqual([
      { concepto: "Ajuste al confirmar el valor", monto: 1_500 },
    ]);
    expect(totalMostrado(d)).toBe(7_500);

    // Con el mismo valor no hay nada que explicar.
    const igual = detalleDeCobro(
      pago({ concepto: "servicio", referenciaId: "srv-1", monto: 6_000 }),
      { ...VACIO, servicios: [servicio] },
    );
    expect(igual.subtotal).toBeUndefined();
    expect(igual.ajustes).toEqual([]);
  });

  it("el plan dice cuántos días son y a cuánto", () => {
    const plan: PlanComprado = {
      id: "plan-1",
      clienteId: "cli-1",
      perroId: "maia",
      tipo: "dias",
      diasTotales: 10,
      diasUsados: 3,
      compradoEn: en("08:00"),
      venceEn: "2026-12-31",
      precio: 150_000,
    };
    const d = detalleDeCobro(
      pago({ concepto: "plan", referenciaId: "plan-1", monto: 150_000 }),
      { ...VACIO, planes: [plan] },
    );
    expect(d.lineas[0]).toEqual({
      concepto: "10 días de jardín",
      detalle: "$15.000 por día",
      monto: 150_000,
    });
    expect(d.cuando).toBe("Vale hasta el 31 de diciembre");
    expect(d.notas).toEqual(["Llevas 3 de 10 días usados."]);
  });

  it("la compra lista cada producto con su cantidad", () => {
    const d = detalleDeCobro(
      pago({ concepto: "tienda", referenciaId: "ord-1", monto: 31_700 }),
      {
        ...VACIO,
        ordenes: [
          {
            id: "ord-1",
            clienteId: "cli-1",
            items: [
              { productoId: "p1", nombre: "Kong", cantidad: 2, precioUnitario: 12_900 },
              { productoId: "p2", nombre: "Bolsas", cantidad: 1, precioUnitario: 5_900 },
            ],
            total: 31_700,
            estado: "pendiente",
            creadaEn: en("12:00"),
          },
        ],
      },
    );
    expect(d.lineas[0]).toEqual({
      concepto: "Kong",
      detalle: "2 × $12.900",
      monto: 25_800,
    });
    expect(totalMostrado(d)).toBe(31_700);
  });

  it("el cargo del día de prueba se nombra como cargo, no como el día", () => {
    const base = { ...VACIO, estadias: [estadia({ origen: "dia_de_prueba" })] };
    const dia = detalleDeCobro(
      pago({ concepto: "dia_de_prueba", referenciaId: "est-1", monto: 10_000 }),
      base,
    );
    const cargo = detalleDeCobro(
      pago({ concepto: "dia_de_prueba", referenciaId: "est-1", monto: 5_000 }),
      base,
    );
    expect(dia.lineas[0].concepto).toBe("Día de prueba");
    expect(cargo.lineas[0].concepto).toBe(
      "Cargo por avisar con menos de 24 horas",
    );
  });

  it("dice qué pasó con la plata: pagado, o por devolver", () => {
    const base = { ...VACIO, estadias: [estadia()] };
    const pagado = detalleDeCobro(
      pago({
        referenciaId: "est-1",
        monto: 18_000,
        estado: "pagado",
        pagadoEn: en("20:00"),
      }),
      base,
    );
    expect(pagado.notas.at(-1)).toBe("Pagado el 15 de diciembre.");

    const porDevolver = detalleDeCobro(
      pago({ referenciaId: "est-1", monto: 18_000, estado: "reembolsado" }),
      base,
    );
    expect(porDevolver.notas.at(-1)).toBe(
      "Te lo vamos a devolver por transferencia.",
    );
  });

  it("a Administración le cuenta lo mismo en tercera persona", () => {
    const cancelado = { ...VACIO, estadias: [estadia({ estado: "cancelada" })] };
    const tarde = pago({ referenciaId: "est-1", monto: 18_000 });
    expect(detalleDeCobro(tarde, cancelado, "casa").notas[0]).toBe(
      "Lo canceló con menos de 24 horas de aviso, así que el día se cobra igual.",
    );

    const pagado = pago({
      referenciaId: "est-1",
      monto: 18_000,
      estado: "pagado",
      pagadoEn: en("20:00"),
      metodo: "transferencia",
    });
    expect(detalleDeCobro(pagado, cancelado, "casa").notas.at(-1)).toBe(
      "Pagado el 15 de diciembre por transferencia.",
    );

    const porDevolver = pago({
      referenciaId: "est-1",
      monto: 18_000,
      estado: "reembolsado",
    });
    expect(detalleDeCobro(porDevolver, cancelado, "casa").notas).toEqual([
      "Lo canceló a tiempo, así que este día no se cobra.",
      "Está pagado y hay que devolverlo: aparece en Por devolver.",
    ]);
  });

  it("un recargo perdonado dice que se perdonó, sin inventarle una cuenta", () => {
    const d = detalleDeCobro(
      pago({
        concepto: "recargo_jardin",
        referenciaId: "est-1",
        monto: 0,
        estado: "reembolsado",
      }),
      {
        ...VACIO,
        estadias: [
          estadia({ origen: "plan", inicioReal: en("09:00"), finReal: en("20:10") }),
        ],
      },
      "casa",
    );
    expect(d.titulo).toBe("Retiro tarde de Maia");
    expect(d.cuando).toContain("lo retiraron a las 20:10");
    expect(d.lineas).toEqual([
      {
        concepto: "Recargo perdonado",
        detalle: "Queda en cero como constancia",
        monto: 0,
      },
    ]);
    expect(d.notas).toEqual(["Se decidió no cobrarlo."]);
  });

  it("un cobro anulado no muestra un ajuste que lo lleve a cero", () => {
    const d = detalleDeCobro(
      pago({ referenciaId: "est-1", monto: 0, estado: "reembolsado" }),
      {
        ...VACIO,
        estadias: [
          estadia({
            estado: "cancelada",
            cotizacion: {
              lineas: [{ concepto: "Jardín", monto: 18_000 }],
              subtotal: 18_000,
              descuentos: [],
              total: 18_000,
            },
          }),
        ],
      },
      "casa",
    );
    expect(d.lineas[0].concepto).toBe("Cobro anulado");
    expect(d.ajustes).toEqual([]);
    expect(d.subtotal).toBeUndefined();
    expect(totalMostrado(d)).toBe(0);
  });

  it("sin lo que lo originó, igual dice qué es y cuánto", () => {
    const d = detalleDeCobro(
      pago({ concepto: "saldo_hotel", referenciaId: "no-existe", monto: 9_000 }),
      VACIO,
    );
    expect(d.titulo).toBe("Saldo de hotel");
    expect(totalMostrado(d)).toBe(9_000);
  });
});

/*
 * La invariante: lo que se le muestra al dueño suma lo que se le cobró. Se
 * prueba con TODOS los cobros de los dos escenarios de la demo, que traen
 * cada concepto en cada estado —abonos de estadías ya cerradas, recargos
 * perdonados, días de prueba cancelados tarde, cuentas del mes—.
 */
describe.each([
  ["los casos de prueba", generarSeedDeCasos("2026-12-03")],
  ["la historia de 60 días", generarSeed("2026-12-03")],
])("con %s", (_nombre, datos) => {
  const contextoDe = (clienteId: string): ContextoDeCobros => ({
    perros: datos.perros.filter((p) => p.clienteId === clienteId),
    estadias: datos.estadiasJardin.filter((e) => e.clienteId === clienteId),
    reservas: datos.reservasHotel.filter((r) => r.clienteId === clienteId),
    servicios: datos.servicios.filter((s) => s.clienteId === clienteId),
    planes: datos.planes.filter((p) => p.clienteId === clienteId),
    ordenes: datos.ordenes.filter((o) => o.clienteId === clienteId),
    cuentas: datos.cuentasMensuales.filter((c) => c.clienteId === clienteId),
    pagos: datos.pagos.filter((p) => p.clienteId === clienteId),
  });

  it("el detalle de cada cobro suma lo que se cobró", () => {
    const malos = datos.pagos
      .map((p) => ({ p, d: detalleDeCobro(p, contextoDe(p.clienteId)) }))
      .filter(({ p, d }) => totalMostrado(d) !== p.monto)
      .map(({ p, d }) => `${p.concepto} ${p.monto} ≠ ${totalMostrado(d)}`);
    expect(malos).toEqual([]);
  });

  it("para Administración también suma, con los anulados incluidos", () => {
    const malos = datos.pagos
      .map((p) => ({ p, d: detalleDeCobro(p, contextoDe(p.clienteId), "casa") }))
      .filter(({ p, d }) => totalMostrado(d) !== p.monto)
      .map(({ p, d }) => `${p.concepto} ${p.monto} ≠ ${totalMostrado(d)}`);
    expect(malos).toEqual([]);
  });

  it("a Administración no se le habla de tú", () => {
    // Las notas del dueño dicen "lo cancelaste", "tu pago", "te lo
    // devolvemos". Leídas en Pagos, eso es hablarle a la dueña como si
    // fuera la clienta.
    const deTu = /\b(tu|tus|te|llevas|reservaste|cancelaste|pagaste)\b/i;
    const malas = datos.pagos
      .flatMap((p) => detalleDeCobro(p, contextoDe(p.clienteId), "casa").notas)
      .filter((nota) => deTu.test(nota));
    expect([...new Set(malas)]).toEqual([]);
  });

  it("todos encuentran de qué son, y ninguno queda sin líneas", () => {
    const sinNombre = datos.pagos
      .map((p) => ({ p, d: detalleDeCobro(p, contextoDe(p.clienteId)) }))
      .filter(({ d }) => d.lineas.length === 0 || !d.cuando)
      .map(({ p }) => `${p.concepto} ${p.referenciaId}`);
    expect(sinNombre).toEqual([]);
  });
});
