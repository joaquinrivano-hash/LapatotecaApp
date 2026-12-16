import { beforeEach, describe, expect, it } from "vitest";
import type { DatosPatoteca } from "@/lib/data/seed";
import { crearAlmacenMemoria } from "@/lib/repo/almacen";
import { CLAVE_ALMACEN, crearRepositorioLocal } from "@/lib/repo/local";
import type { RepositorioPatoteca } from "@/lib/repo/tipos";
import { crearCanalSimulado } from "@/lib/integraciones/mensajeria";
import { instanteEnHora } from "@/lib/utils/fecha";
import { calcularPrecioJardin } from "@/lib/rules/precio-jardin";
import { NEGOCIO } from "@/lib/config/negocio";
import { PRECIOS } from "@/lib/config/precios";
import { registrarLlegadaHotel, registrarSalidaHotel } from "./asistencia";
import { marcarPagado } from "./cobranza";
import { crearReservaHotel } from "./reservas";
import type {
  Cliente,
  EstadiaJardin,
  Perro,
  ReservaHotel,
  ServicioAgendado,
} from "@/lib/types";
import {
  cobrarLlegada,
  cobrarPendiente,
  cobrarRecargo,
  llegadasPorDecidir,
  perdonarLlegada,
  perdonarPendiente,
  confirmarServicio,
  serviciosPorConfirmar,
  cobrosPendientesPorCliente,
  diasPorCobrar,
  emitirDiaDeJardin,
  DecisionImposible,
  devolucionesPorTransferir,
  marcarDevolucionTransferida,
  emitirSaldoHotel,
  perdonarRecargo,
  recargosPorDecidir,
  saldosPorEmitir,
} from "./cobros-pendientes";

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

/** Una jornada ya cerrada, con la hora de salida que se le indique. */
function cerrada(finReal: string, id = "est-001"): EstadiaJardin {
  return {
    id,
    clienteId: CLIENTE.id,
    perroId: PELUSA.id,
    fecha: DIA,
    inicioProgramado: en("08:00"),
    finProgramado: en("18:00"),
    inicioReal: en("08:00"),
    finReal: en(finReal),
    origen: "dia_suelto",
    estado: "finalizada",
    creadaEn: en("10:00", "2026-06-10"),
  };
}

/**
 * La misma jornada, de un perro con plan: es el que paga el retiro tarde
 * desde el cierre del jardín. El día suelto recién desde las 21:00.
 */
function conPlan(finReal: string, id = "est-001"): EstadiaJardin {
  return { ...cerrada(finReal, id), origen: "plan" };
}

function reservaCerrada(finReal: string): ReservaHotel {
  return {
    id: "res-001",
    clienteId: CLIENTE.id,
    perroId: PELUSA.id,
    inicioProgramado: en("10:00", "2026-06-14"),
    finProgramado: en("10:00", "2026-06-16"),
    inicioReal: en("10:00", "2026-06-14"),
    finReal: en(finReal, "2026-06-16"),
    paseosContratados: 0,
    estado: "finalizada",
    cotizacion: {
      lineas: [{ concepto: "Alojamiento", monto: 48_000 }],
      subtotal: 48_000,
      descuentos: [],
      total: 48_000,
      abono: 24_000,
    },
    abonoPagado: true,
    creadaEn: en("10:00", "2026-06-01"),
  };
}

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

beforeEach(() => montar({ estadiasJardin: [conPlan("20:30")] }));

describe("el recargo fuera de horario espera una decisión", () => {
  it("aparece en la cola con la hora del retiro y su monto", async () => {
    // Con plan, de las 19:00 a las 20:30 son tres bloques de media hora.
    const cola = await recargosPorDecidir(repo);
    expect(cola).toHaveLength(1);
    expect(cola[0].retiro).toBe(en("20:30"));
    expect(cola[0].monto).toBe(1_500);
  });

  it("un retiro a la hora no aparece", async () => {
    montar({ estadiasJardin: [cerrada("17:30")] });
    expect(await recargosPorDecidir(repo)).toEqual([]);
  });

  it("con plan no hay gracia: diez minutos tarde ya esperan una decisión", async () => {
    // La dueña prefiere ver cada retiro tarde y perdonarlo ella.
    montar({ estadiasJardin: [conPlan("19:10")] });
    const cola = await recargosPorDecidir(repo);
    expect(cola.map((r) => r.monto)).toEqual([500]);
  });

  it("el día suelto no entra hasta pasadas las 21:00", async () => {
    montar({ estadiasJardin: [cerrada("20:30")] });
    expect(await recargosPorDecidir(repo)).toEqual([]);

    montar({ estadiasJardin: [cerrada("21:20")] });
    const cola = await recargosPorDecidir(repo);
    expect(cola.map((r) => r.monto)).toEqual([5_000]);
  });

  it("una jornada todavía abierta no se decide", async () => {
    montar({
      estadiasJardin: [{ ...conPlan("20:30"), estado: "presente", finReal: undefined }],
    });
    expect(await recargosPorDecidir(repo)).toEqual([]);
  });
});

describe("cobrarlo", () => {
  it("emite el recargo pendiente y lo saca de la cola", async () => {
    const pago = await cobrarRecargo(repo, "est-001", en("21:00"));

    expect(pago.concepto).toBe("recargo_jardin");
    expect(pago.monto).toBe(1_500);
    expect(pago.estado).toBe("pendiente");
    expect(await recargosPorDecidir(repo)).toEqual([]);
  });

  it("no se puede cobrar dos veces el mismo retiro", async () => {
    await cobrarRecargo(repo, "est-001", en("21:00"));
    await expect(cobrarRecargo(repo, "est-001", en("21:05"))).rejects.toThrow(
      DecisionImposible,
    );
  });

  it("no cobra un retiro que no tiene recargo", async () => {
    montar({ estadiasJardin: [cerrada("17:30")] });
    await expect(cobrarRecargo(repo, "est-001")).rejects.toThrow(
      DecisionImposible,
    );
  });
});

describe("perdonarlo", () => {
  it("deja rastro en vez de desaparecer", async () => {
    // Un cobro que se borra no deja cómo explicar, el día 1, por qué ese
    // retiro tarde no se cobró.
    const pago = await perdonarRecargo(repo, "est-001", en("21:00"));

    expect(pago.monto).toBe(0);
    expect(pago.estado).toBe("reembolsado");
    expect(await repo.pagos.listar()).toHaveLength(1);
  });

  it("lo saca de la cola: perdonado es decidido", async () => {
    await perdonarRecargo(repo, "est-001", en("21:00"));
    expect(await recargosPorDecidir(repo)).toEqual([]);
  });

  it("no suma nada por cobrar", async () => {
    await perdonarRecargo(repo, "est-001", en("21:00"));
    expect(await repo.pagos.porCobrar()).toEqual([]);
  });

  it("perdonado no se puede volver a cobrar", async () => {
    await perdonarRecargo(repo, "est-001", en("21:00"));
    await expect(cobrarRecargo(repo, "est-001")).rejects.toThrow(
      DecisionImposible,
    );
  });
});

describe("el saldo de hotel se emite, no se decide", () => {
  beforeEach(() =>
    montar({ estadiasJardin: [], reservasHotel: [reservaCerrada("10:00")] }),
  );

  it("queda calculado contra el abono ya pagado", async () => {
    const cola = await saldosPorEmitir(repo);
    expect(cola).toHaveLength(1);
    // 48.000 de dos noches menos los 24.000 del abono.
    expect(cola[0].saldo).toBe(24_000);
  });

  it("emitido sale de la cola", async () => {
    const pago = await emitirSaldoHotel(repo, "res-001", en("11:00"));
    expect(pago.concepto).toBe("saldo_hotel");
    expect(pago.monto).toBe(24_000);
    expect(await saldosPorEmitir(repo)).toEqual([]);
  });

  it("no se emite dos veces", async () => {
    await emitirSaldoHotel(repo, "res-001", en("11:00"));
    await expect(emitirSaldoHotel(repo, "res-001")).rejects.toThrow(
      DecisionImposible,
    );
  });

  it("una salida tarde sube el saldo, sin pedirle permiso a nadie", async () => {
    // A diferencia del jardín, acá no hay decisión: el hotel se paga según
    // la salida real y pasada la tolerancia corre la hora extra.
    montar({ estadiasJardin: [], reservasHotel: [reservaCerrada("16:00")] });
    const [{ saldo }] = await saldosPorEmitir(repo);
    expect(saldo).toBeGreaterThan(24_000);
  });
});

describe("el saldo de hotel, de punta a punta", () => {
  // Todo pasa por el flujo real: se reserva, se paga el abono, el perro llega
  // y se va. Con la reserva cerrada armada a mano —como arriba— el error no
  // se veía: el abono que se pisaba era justo el que el test escribía bien.

  /** Cuando se reserva: unos días antes. Un día que ya pasó no se agenda. */
  const ANTES = en("10:00", "2026-06-10");

  /** Una ficha que pasa la admisión: reservar la revisa. */
  const AL_DIA: Perro = {
    ...PELUSA,
    vacunas: NEGOCIO.admision.vacunasObligatorias.map((tipo) => ({
      tipo,
      fechaAplicacion: "2026-01-01",
      fechaVencimiento: "2027-01-01",
    })),
    desparasitadoHasta: "2027-01-01",
    sociable: true,
  };
  const HERMANO: Perro = { ...AL_DIA, id: "perro-002", nombre: "Moro" };

  beforeEach(() => montar({ perros: [AL_DIA, HERMANO], estadiasJardin: [] }));

  /** Reserva desde el 15 a las 10:00, paga el abono y llega a su hora. */
  async function reservarYLlegar(
    noches: number,
    extras: {
      paseosContratados?: number;
      paseosCortosContratados?: number;
      pagarAbono?: boolean;
    } = {},
  ) {
    const { pagarAbono = true, ...paseos } = extras;
    const { reserva, abono } = await crearReservaHotel(
      repo,
      {
        perroId: AL_DIA.id,
        inicio: en("10:00"),
        fin: en("10:00", `2026-06-${15 + noches}`),
        ...paseos,
      },
      ANTES,
    );
    if (pagarAbono) await marcarPagado(repo, abono.id, "transferencia", ANTES);
    await registrarLlegadaHotel(repo, reserva.id, en("10:00"));
    return { id: reserva.id, abono: abono.monto };
  }

  async function saldoEnCola(): Promise<number | null> {
    const cola = await saldosPorEmitir(repo);
    return cola.length > 0 ? cola[0].saldo : null;
  }

  it("se queda una noche más: el saldo es contra lo que pagó de abono", async () => {
    // El caso medido el 2-12: reservó una noche ($24.000, abonó $12.000) y
    // se quedó dos ($48.000). La cola ofrecía emitir $24.000, porque el
    // retiro había pisado el abono con la mitad del total real.
    const { id, abono } = await reservarYLlegar(1);
    expect(abono).toBe(12_000);

    const salida = await registrarSalidaHotel(repo, id, en("10:00", "2026-06-17"));
    expect(salida.saldoPorCobrar).toBe(36_000);
    expect(await saldoEnCola()).toBe(36_000);

    const pago = await emitirSaldoHotel(repo, id, en("11:00", "2026-06-17"));
    expect(pago.monto).toBe(36_000);
    expect(await saldosPorEmitir(repo)).toEqual([]);

    // Y la cuenta cierra: abono más saldo es lo que costó la estadía.
    const suyos = await repo.pagos.porCliente(CLIENTE.id);
    expect(suyos.reduce((suma, p) => suma + p.monto, 0)).toBe(48_000);
  });

  it("la cotización guardada conserva el abono de la reserva", async () => {
    const { id } = await reservarYLlegar(1);
    const { reserva } = await registrarSalidaHotel(
      repo,
      id,
      en("10:00", "2026-06-17"),
    );
    expect(reserva.cotizacion.total).toBe(48_000);
    expect(reserva.cotizacion.abono).toBe(12_000);
  });

  it("se va antes: no se le cobra de más contra lo que pagó", async () => {
    // Reservó tres noches ($72.000, abonó $36.000) y se fue a las dos
    // ($48.000). Con el abono pisado en $24.000 la cola pedía $24.000.
    const { id } = await reservarYLlegar(3);
    const salida = await registrarSalidaHotel(repo, id, en("10:00", "2026-06-17"));

    expect(salida.saldoPorCobrar).toBe(12_000);
    expect(await saldoEnCola()).toBe(12_000);
  });

  it("se va antes y el abono ya cubría todo: no queda nada que emitir", async () => {
    // Dos noches reservadas, una usada: los $24.000 del abono son la noche.
    const { id } = await reservarYLlegar(2);
    const salida = await registrarSalidaHotel(repo, id, en("10:00", "2026-06-16"));

    expect(salida.saldoPorCobrar).toBe(0);
    expect(await saldosPorEmitir(repo)).toEqual([]);
    await expect(emitirSaldoHotel(repo, id)).rejects.toThrow(DecisionImposible);
  });

  it("corregir la salida mueve el saldo, las veces que haga falta", async () => {
    // Antes empeoraba con cada corrección: la segunda vez, la cotización
    // "original" ya era la pisada.
    const { id } = await reservarYLlegar(1);
    await registrarSalidaHotel(repo, id, en("10:00", "2026-06-17"));

    const tarde = await registrarSalidaHotel(
      repo,
      id,
      en("12:00", "2026-06-18"),
      en("10:00", "2026-06-18"),
    );
    expect(tarde.saldoPorCobrar).toBe(72_000 - 12_000);
    expect(await saldoEnCola()).toBe(60_000);

    const aSuHora = await registrarSalidaHotel(
      repo,
      id,
      en("12:05", "2026-06-18"),
      en("10:00", "2026-06-16"),
    );
    expect(aSuHora.saldoPorCobrar).toBe(12_000);
    expect(await saldoEnCola()).toBe(12_000);
    expect(aSuHora.reserva.cotizacion.abono).toBe(12_000);
  });

  it("corregir la llegada de una estadía cerrada también", async () => {
    const { id } = await reservarYLlegar(1);
    await registrarSalidaHotel(repo, id, en("10:00", "2026-06-17"));

    // En realidad había llegado un día antes: son tres noches.
    const corregida = await registrarLlegadaHotel(
      repo,
      id,
      en("12:00", "2026-06-17"),
      en("10:00", "2026-06-14"),
    );
    expect(corregida.estado).toBe("finalizada");
    expect(corregida.cotizacion.total).toBe(72_000);
    expect(corregida.cotizacion.abono).toBe(12_000);
    expect(await saldoEnCola()).toBe(60_000);
  });

  it("el segundo perro conserva su descuento al retiro", async () => {
    // El hermano viene al jardín ese día, así que la reserva nace con el 20%.
    montar({
      perros: [AL_DIA, HERMANO],
      estadiasJardin: [{ ...cerrada("18:00"), perroId: HERMANO.id, estado: "esperada", finReal: undefined, inicioReal: undefined }],
    });
    const { id, abono } = await reservarYLlegar(2);
    expect(abono).toBe(19_200);

    // Se va cinco horas tarde: tres horas adicionales, y el 20% sigue ahí.
    // Cotizando de cero el total era $51.000 y se perdía el descuento.
    const salida = await registrarSalidaHotel(repo, id, en("15:00", "2026-06-17"));
    expect(salida.reserva.cotizacion.total).toBe(40_800);
    expect(salida.saldoPorCobrar).toBe(40_800 - 19_200);
    expect(await saldoEnCola()).toBe(21_600);
  });

  it("los paseos de 15 minutos se cobran al retiro", async () => {
    // Una noche, un paseo de media hora y dos de 15 minutos. El retiro
    // cotizaba solo con los de media hora y los cortos no se cobraban nunca.
    const { id, abono } = await reservarYLlegar(1, {
      paseosContratados: 1,
      paseosCortosContratados: 2,
    });
    const total = 24_000 + PRECIOS.paseo[30] + 2 * PRECIOS.paseo[15];
    expect(abono).toBe(total / 2);

    const salida = await registrarSalidaHotel(repo, id, en("10:00", "2026-06-16"));
    expect(salida.diferencia).toBe(0);
    expect(salida.reserva.cotizacion.total).toBe(total);
    expect(await saldoEnCola()).toBe(total / 2);
  });

  it("un abono que sigue pendiente no se cobra otra vez adentro del saldo", async () => {
    // Llegó sin haber transferido. El abono se debe por su cuenta, así que
    // el saldo es el resto: entre los dos cobros suman la estadía.
    const { id } = await reservarYLlegar(1, { pagarAbono: false });
    await registrarSalidaHotel(repo, id, en("10:00", "2026-06-17"));
    await emitirSaldoHotel(repo, id, en("11:00", "2026-06-17"));

    const porCobrar = await repo.pagos.porCobrar();
    expect(porCobrar.map((p) => p.monto).sort()).toEqual([12_000, 36_000]);
  });

  it("al cuidador, que no ve los abonos, el aviso le sale igual", async () => {
    // En la nube la base le muestra solo los cobros de su turno. Sin el
    // cobro a la vista el abono sale de la cotización, que ya no se pisa.
    const { id } = await reservarYLlegar(1);
    const delTurno = ["dia_suelto", "dia_de_prueba", "saldo_hotel"];
    const comoCuidador: RepositorioPatoteca = {
      ...repo,
      pagos: {
        ...repo.pagos,
        porCliente: async (clienteId) =>
          (await repo.pagos.porCliente(clienteId)).filter((p) =>
            delTurno.includes(p.concepto),
          ),
      },
    };

    const salida = await registrarSalidaHotel(
      comoCuidador,
      id,
      en("10:00", "2026-06-17"),
    );
    expect(salida.saldoPorCobrar).toBe(36_000);

    const corregida = await registrarSalidaHotel(
      comoCuidador,
      id,
      en("10:30", "2026-06-17"),
      en("10:00", "2026-06-18"),
    );
    expect(corregida.saldoPorCobrar).toBe(60_000);
  });

  it("una estadía cerrada antes del arreglo, con el abono pisado, sale bien", async () => {
    // Así quedaron en producción: la cotización guardada dice que el abono
    // fue la mitad del total REAL ($24.000), pero el cobro dice lo que se
    // pagó ($12.000). Manda el cobro.
    montar({
      estadiasJardin: [],
      reservasHotel: [reservaCerrada("10:00")],
      pagos: [
        {
          id: "pago-abono",
          clienteId: CLIENTE.id,
          concepto: "abono_hotel",
          referenciaId: "res-001",
          monto: 12_000,
          estado: "pagado",
          metodo: "transferencia",
          emitidoEn: en("10:00", "2026-06-01"),
          pagadoEn: en("12:00", "2026-06-01"),
        },
      ],
    });

    expect(await saldoEnCola()).toBe(36_000);
    const pago = await emitirSaldoHotel(repo, "res-001", en("11:00", "2026-06-16"));
    expect(pago.monto).toBe(36_000);
  });
});

describe("el día que nadie alcanzó a pagar por adelantado", () => {
  it("un ingreso no planificado queda esperando que lo emitan", async () => {
    montar({
      estadiasJardin: [
        { ...cerrada("17:30"), cotizacion: { lineas: [], subtotal: 16_000, descuentos: [], total: 16_000 } },
      ],
    });

    const [dia] = await diasPorCobrar(repo);
    expect(dia.monto).toBe(16_000);

    const pago = await emitirDiaDeJardin(repo, "est-001", en("18:00"));
    expect(pago.concepto).toBe("dia_suelto");
    expect(pago.monto).toBe(16_000);
    expect(await diasPorCobrar(repo)).toEqual([]);
  });

  it("un día reservado desde el portal no aparece: ya venía cobrado", async () => {
    montar({
      estadiasJardin: [
        { ...cerrada("17:30"), cotizacion: { lineas: [], subtotal: 16_000, descuentos: [], total: 16_000 } },
      ],
      pagos: [
        {
          id: "pago-1",
          clienteId: CLIENTE.id,
          concepto: "dia_suelto",
          referenciaId: "est-001",
          monto: 16_000,
          estado: "pendiente",
          emitidoEn: en("09:00"),
        },
      ],
    });
    expect(await diasPorCobrar(repo)).toEqual([]);
  });

  it("un día con plan tampoco: el pack ya lo pagó", async () => {
    montar({ estadiasJardin: [{ ...cerrada("17:30"), origen: "plan" }] });
    expect(await diasPorCobrar(repo)).toEqual([]);
  });
});

describe("agrupado por dueño", () => {
  const OTRO_PERRO: Perro = { ...PELUSA, id: "perro-002", nombre: "Rocco" };
  const OTRO_CLIENTE: Cliente = {
    ...CLIENTE,
    id: "cli-002",
    nombre: "Mariana",
    apellido: "Vera",
  };
  const PERRO_AJENO: Perro = {
    ...PELUSA,
    id: "perro-003",
    nombre: "Kira",
    clienteId: OTRO_CLIENTE.id,
  };

  it("junta los dos perros de un mismo dueño en una sola fila", async () => {
    // Dos perros de Javiera salieron tarde el mismo día. Eso es una
    // conversación con Javiera, no dos.
    montar({
      perros: [PELUSA, OTRO_PERRO],
      estadiasJardin: [
        conPlan("20:30", "est-001"),
        { ...conPlan("21:30", "est-002"), perroId: OTRO_PERRO.id },
      ],
    });

    const grupos = await cobrosPendientesPorCliente(repo);
    expect(grupos).toHaveLength(1);
    expect(grupos[0].cliente.nombre).toBe("Javiera");
    expect(grupos[0].pendientes).toHaveLength(2);
    // Uno se fue a las 20:30 (tres bloques) y el otro a las 21:30 (los
    // cuatro bloques y el cargo fijo de después de las 21:00).
    expect(grupos[0].total).toBe(1_500 + 7_000);
  });

  it("no mezcla dueños distintos", async () => {
    montar({
      clientes: [CLIENTE, OTRO_CLIENTE],
      perros: [PELUSA, PERRO_AJENO],
      estadiasJardin: [
        conPlan("20:30", "est-001"),
        { ...conPlan("20:30", "est-002"), perroId: PERRO_AJENO.id, clienteId: OTRO_CLIENTE.id },
      ],
    });

    const grupos = await cobrosPendientesPorCliente(repo);
    expect(grupos).toHaveLength(2);
    expect(grupos.map((g) => g.pendientes.length)).toEqual([1, 1]);
  });

  it("junta tipos distintos del mismo dueño", async () => {
    montar({
      estadiasJardin: [conPlan("20:30")],
      reservasHotel: [reservaCerrada("10:00")],
    });

    const [grupo] = await cobrosPendientesPorCliente(repo);
    expect(grupo.pendientes.map((p) => p.tipo).sort()).toEqual([
      "recargo",
      "saldo_hotel",
    ]);
    expect(grupo.total).toBe(1_500 + 24_000);
  });

  it("ordena por lo que lleva más tiempo esperando", async () => {
    // Lo que se añeja es lo que se termina no cobrando.
    montar({
      clientes: [CLIENTE, OTRO_CLIENTE],
      perros: [PELUSA, PERRO_AJENO],
      estadiasJardin: [
        { ...conPlan("20:30", "est-001"), fecha: "2026-06-20" },
        {
          ...conPlan("20:30", "est-002"),
          fecha: "2026-06-10",
          perroId: PERRO_AJENO.id,
          clienteId: OTRO_CLIENTE.id,
        },
      ],
    });

    const grupos = await cobrosPendientesPorCliente(repo);
    expect(grupos.map((g) => g.cliente.nombre)).toEqual(["Mariana", "Javiera"]);
  });

  it("cobrarPendiente resuelve cualquiera de los tres tipos", async () => {
    montar({
      estadiasJardin: [conPlan("20:30")],
      reservasHotel: [reservaCerrada("10:00")],
    });

    const [grupo] = await cobrosPendientesPorCliente(repo);
    for (const pendiente of grupo.pendientes) {
      await cobrarPendiente(repo, pendiente, en("22:00"));
    }
    expect(await cobrosPendientesPorCliente(repo)).toEqual([]);
    expect((await repo.pagos.listar()).map((p) => p.concepto).sort()).toEqual([
      "recargo_jardin",
      "saldo_hotel",
    ]);
  });
});

describe("las devoluciones que todavía no salen", () => {
  const PAGO_REEMBOLSADO = {
    id: "pago-dev",
    clienteId: CLIENTE.id,
    concepto: "dia_suelto" as const,
    referenciaId: "est-001",
    monto: 18_000,
    estado: "reembolsado" as const,
    emitidoEn: en("09:00"),
  };

  it("aparece la plata que entró y tiene que salir", async () => {
    montar({ estadiasJardin: [], pagos: [PAGO_REEMBOLSADO] });
    const [devolucion] = await devolucionesPorTransferir(repo);
    expect(devolucion.pago.monto).toBe(18_000);
    expect(devolucion.cliente.nombre).toBe("Javiera");
  });

  it("un reembolso en cero NO aparece: nunca alcanzó a pagar", async () => {
    // Ese es el caso del cobro pendiente que se anuló. Anularlo ya fue la
    // devolución; no hay plata que mover y mostrarlo haría buscar una
    // transferencia que no existe.
    montar({
      estadiasJardin: [],
      pagos: [{ ...PAGO_REEMBOLSADO, monto: 0 }],
    });
    expect(await devolucionesPorTransferir(repo)).toEqual([]);
  });

  it("lleva la cuenta del cliente para poder transferirle", async () => {
    montar({
      estadiasJardin: [],
      clientes: [
        {
          ...CLIENTE,
          datosBancarios: {
            titular: "Javiera Soto",
            rut: "11.111.111-1",
            banco: "Banco de Chile",
            tipoDeCuenta: "Cuenta corriente",
            numero: "00012345678",
          },
        },
      ],
      pagos: [PAGO_REEMBOLSADO],
    });
    const [devolucion] = await devolucionesPorTransferir(repo);
    expect(devolucion.cuenta?.numero).toBe("00012345678");
  });

  it("marcada como transferida sale de la lista", async () => {
    montar({ estadiasJardin: [], pagos: [PAGO_REEMBOLSADO] });
    await marcarDevolucionTransferida(repo, "pago-dev", en("12:00"));

    expect(await devolucionesPorTransferir(repo)).toEqual([]);
    expect((await repo.pagos.obtener("pago-dev"))!.devolucionTransferidaEn)
      .toBe(en("12:00"));
  });

  it("no se transfiere dos veces", async () => {
    montar({ estadiasJardin: [], pagos: [PAGO_REEMBOLSADO] });
    await marcarDevolucionTransferida(repo, "pago-dev", en("12:00"));
    await expect(
      marcarDevolucionTransferida(repo, "pago-dev"),
    ).rejects.toThrow(DecisionImposible);
  });
});

describe("avisarle al dueño del cobro que no pidió", () => {
  beforeEach(() => montar({ estadiasJardin: [conPlan("20:30")] }));

  it("sin canal cobra igual: un mensaje que no sale no frena un cobro", async () => {
    const [grupo] = await cobrosPendientesPorCliente(repo);
    await cobrarPendiente(repo, grupo.pendientes[0], en("21:00"));

    expect(await repo.pagos.listar()).toHaveLength(1);
    expect(await repo.mensajes.listar()).toEqual([]);
  });

  it("con canal deja el mensaje en la bandeja, con el monto y el motivo", async () => {
    const [grupo] = await cobrosPendientesPorCliente(repo);
    await cobrarPendiente(
      repo,
      grupo.pendientes[0],
      en("21:00"),
      crearCanalSimulado(),
    );

    const [mensaje] = await repo.mensajes.listar();
    expect(mensaje.plantilla).toBe("cobro_emitido");
    expect(mensaje.vistaPrevia).toContain("retiro fuera de horario");
    expect(mensaje.vistaPrevia).toContain("$1.500");
    expect(mensaje.vistaPrevia).toContain("Javiera");
    // Queda amarrado al cobro: desde la bandeja se puede llegar a él.
    expect(mensaje.referencia).toEqual({
      tipo: "pago",
      id: (await repo.pagos.listar())[0].id,
    });
  });

  it("el saldo de hotel se explica como saldo, no como recargo", async () => {
    montar({ estadiasJardin: [], reservasHotel: [reservaCerrada("10:00")] });
    const [grupo] = await cobrosPendientesPorCliente(repo);
    await cobrarPendiente(
      repo,
      grupo.pendientes[0],
      en("11:00"),
      crearCanalSimulado(),
    );

    const [mensaje] = await repo.mensajes.listar();
    expect(mensaje.vistaPrevia).toContain("saldo de la estadía en el hotel");
  });

  it("perdonar no manda nada: no hay cobro que avisar", async () => {
    await perdonarRecargo(repo, "est-001", en("21:00"));
    expect(await repo.mensajes.listar()).toEqual([]);
  });
});


/* ── Los servicios pedidos desde el portal ─────────────────────────── */

describe("servicios por confirmar", () => {
  /** Lo que deja `agendarServicio`: agendado, sin cobro y sin precio firme. */
  function pedido(
    id: string,
    creadoEn: string,
    total = 18_000,
  ): ServicioAgendado {
    return {
      id,
      clienteId: CLIENTE.id,
      perroId: PELUSA.id,
      tipo: "spa",
      fechaHora: en("11:00"),
      nivelSpa: "peloCorto",
      estado: "por_confirmar",
      cotizacion: {
        lineas: [{ concepto: "Baño pelo corto", monto: total }],
        subtotal: total,
        descuentos: [],
        total,
      },
      creadoEn,
    };
  }

  it("lista lo que el dueño pidió y todavía no tiene precio", async () => {
    montar({ servicios: [pedido("srv-1", en("09:00", "2026-06-12"))] });

    const cola = await serviciosPorConfirmar(repo);

    expect(cola).toHaveLength(1);
    expect(cola[0].cotizado).toBe(18_000);
    expect(cola[0].perro?.nombre).toBe("Pelusa");
    expect(cola[0].cliente?.nombre).toBe("Javiera");
  });

  it("no lista uno que ya tiene su valor confirmado", async () => {
    montar({
      servicios: [
        { ...pedido("srv-1", en("09:00", "2026-06-12")), estado: "agendado" },
      ],
    });

    expect(await serviciosPorConfirmar(repo)).toEqual([]);
  });

  // Lo que se añeja es lo que se termina no cobrando, y acá además hay
  // alguien esperando que le hablen.
  it("pone primero al que lleva más tiempo esperando", async () => {
    montar({
      servicios: [
        pedido("nuevo", en("09:00", "2026-06-14")),
        pedido("viejo", en("09:00", "2026-06-11")),
      ],
    });

    const cola = await serviciosPorConfirmar(repo);
    expect(cola.map((c) => c.servicio.id)).toEqual(["viejo", "nuevo"]);
  });

  it("confirmar emite el cobro por el valor que fijó la casa", async () => {
    montar({ servicios: [pedido("srv-1", en("09:00", "2026-06-12"))] });

    const { servicio, pago } = await confirmarServicio(
      repo,
      "srv-1",
      24_000,
      en("12:00"),
    );

    expect(pago.monto).toBe(24_000);
    expect(pago.concepto).toBe("servicio");
    expect(pago.estado).toBe("pendiente");
    expect(pago.referenciaId).toBe("srv-1");
    expect(servicio.estado).toBe("agendado");

    // Y sale de la cola: ya se decidió.
    expect(await serviciosPorConfirmar(repo)).toEqual([]);
  });

  // La cotización es lo que el dueño VIO, y por eso quedó guardada. El
  // valor final vive en el cobro, igual que el saldo del hotel.
  it("no reescribe la cotización que vio el dueño", async () => {
    montar({ servicios: [pedido("srv-1", en("09:00", "2026-06-12"))] });

    const { servicio } = await confirmarServicio(repo, "srv-1", 24_000, en("12:00"));

    expect(servicio.cotizacion.total).toBe(18_000);
  });

  it("confirmar dos veces no cobra dos veces", async () => {
    montar({ servicios: [pedido("srv-1", en("09:00", "2026-06-12"))] });
    await confirmarServicio(repo, "srv-1", 24_000, en("12:00"));

    await expect(
      confirmarServicio(repo, "srv-1", 24_000, en("12:30")),
    ).rejects.toBeInstanceOf(DecisionImposible);

    const pagos = await repo.pagos.listar();
    expect(pagos.filter((p) => p.referenciaId === "srv-1")).toHaveLength(1);
  });

  it("rechaza un monto que no es un monto", async () => {
    montar({ servicios: [pedido("srv-1", en("09:00", "2026-06-12"))] });

    await expect(
      confirmarServicio(repo, "srv-1", Number.NaN, en("12:00")),
    ).rejects.toBeInstanceOf(DecisionImposible);
    await expect(
      confirmarServicio(repo, "srv-1", -1_000, en("12:00")),
    ).rejects.toBeInstanceOf(DecisionImposible);
  });

  // Emitir un cobro es avisarlo: el dueño no estuvo cuando se fijó el precio.
  it("avisa al dueño por el canal configurado", async () => {
    montar({ servicios: [pedido("srv-1", en("09:00", "2026-06-12"))] });

    await confirmarServicio(
      repo,
      "srv-1",
      24_000,
      en("12:00"),
      crearCanalSimulado(),
    );

    const mensajes = await repo.mensajes.listar();
    expect(mensajes).toHaveLength(1);
    expect(mensajes[0].clienteId).toBe(CLIENTE.id);
  });

  it("sin canal el cobro se emite igual", async () => {
    montar({ servicios: [pedido("srv-1", en("09:00", "2026-06-12"))] });

    const { pago } = await confirmarServicio(repo, "srv-1", 24_000, en("12:00"));

    expect(pago.monto).toBe(24_000);
    expect(await repo.mensajes.listar()).toEqual([]);
  });
});

describe("el día y el retiro tarde se cobran por caminos distintos", () => {
  // El perro sin reserva que llegó a las 15:00 y se fue a las 21:30: paga
  // su día por las horas que estuvo, y el cargo fijo por irse pasadas las
  // 21:00 espera su decisión.
  function sinReservaYTarde(indicePerro = 0): EstadiaJardin {
    return {
      ...cerrada("21:30"),
      inicioProgramado: en("15:00"),
      inicioReal: en("15:00"),
      cotizacion: calcularPrecioJardin({
        inicio: en("15:00"),
        fin: en("21:30"),
        origen: "dia_suelto",
        indicePerro,
      }),
    };
  }

  beforeEach(() => montar({ estadiasJardin: [sinReservaYTarde()] }));

  it("el día por cobrar no trae el recargo adentro", async () => {
    const [dia] = await diasPorCobrar(repo, en("12:00", "2026-06-16"));
    expect(dia.monto).toBe(16_000);

    const [recargo] = await recargosPorDecidir(repo);
    expect(recargo.monto).toBe(5_000);
  });

  it("al dueño se le suma una sola vez", async () => {
    const [dueno] = await cobrosPendientesPorCliente(repo);
    expect(dueno.total).toBe(21_000);
  });

  it("emitir el día no cobra el recargo, que sigue esperando", async () => {
    const pago = await emitirDiaDeJardin(repo, "est-001", en("12:00", "2026-06-16"));
    expect(pago.monto).toBe(16_000);
    expect(await recargosPorDecidir(repo)).toHaveLength(1);
  });

  it("perdonar el recargo deja el día en su valor", async () => {
    await perdonarRecargo(repo, "est-001");
    const [dueno] = await cobrosPendientesPorCliente(repo);
    expect(dueno.total).toBe(16_000);
  });

  it("el descuento de segundo perro va sobre el día", async () => {
    montar({ estadiasJardin: [sinReservaYTarde(1)] });
    const [dia] = await diasPorCobrar(repo, en("12:00", "2026-06-16"));
    expect(dia.monto).toBe(12_800);
  });
});

describe("el perro que sigue en la casa todavía no tiene precio", () => {
  const adentro: EstadiaJardin = {
    ...cerrada("18:00"),
    finReal: undefined,
    estado: "presente",
    cotizacion: calcularPrecioJardin({
      inicio: en("08:00"),
      fin: en("11:00"),
      origen: "dia_suelto",
      retiroEstimado: true,
    }),
  };

  beforeEach(() => montar({ estadiasJardin: [adentro] }));

  it("mientras está adentro, su día no se ofrece para cobrar", async () => {
    expect(await diasPorCobrar(repo, en("16:00"))).toHaveLength(0);
  });

  it("y tampoco se puede emitir, con el motivo dicho", async () => {
    await expect(emitirDiaDeJardin(repo, "est-001", en("16:00"))).rejects.toThrow(
      /Todavía está en la casa/,
    );
  });

  it("si nadie lo cerró, al día siguiente aparece: es la red de seguridad", async () => {
    const dias = await diasPorCobrar(repo, en("09:00", "2026-06-16"));
    expect(dias).toHaveLength(1);
    expect(dias[0].monto).toBe(10_000);
  });
});

describe("la llegada fuera del horario de atención", () => {
  // Sin reserva, llegó a las 21:30 y se fue a las 23:10.
  const DE_NOCHE: EstadiaJardin = {
    ...cerrada("23:10"),
    inicioProgramado: en("21:30"),
    finProgramado: en("23:00"),
    inicioReal: en("21:30"),
    cotizacion: calcularPrecioJardin({
      inicio: en("21:30"),
      fin: en("23:10"),
      origen: "dia_suelto",
    }),
  };

  // Con reserva de hotel a las 20:00, llegó de verdad a las 22:15.
  const HOTEL_DE_NOCHE: ReservaHotel = {
    ...reservaCerrada("10:00"),
    inicioProgramado: en("20:00", "2026-06-14"),
    inicioReal: en("22:15", "2026-06-14"),
  };

  beforeEach(() => montar({ estadiasJardin: [DE_NOCHE], reservasHotel: [] }));

  it("queda esperando una decisión, con el monto de su tramo", async () => {
    const [llegada] = await llegadasPorDecidir(repo);
    expect(llegada).toMatchObject({
      linea: "jardin",
      referenciaId: "est-001",
      monto: 5_000,
      tramo: "21:00 a 22:00",
    });
  });

  it("al dueño se le suma el día por horas y la llegada, sin retiro tarde", async () => {
    const [dueno] = await cobrosPendientesPorCliente(repo);
    const porTipo = Object.fromEntries(
      dueno.pendientes.map((p) => [p.tipo, p.monto]),
    );
    // 1 h 40 min: día corto. Y nada por "retiro fuera de horario".
    expect(porTipo).toEqual({ dia: 10_000, llegada: 5_000 });
    expect(dueno.total).toBe(15_000);
    expect(await recargosPorDecidir(repo)).toEqual([]);
  });

  it("cobrarla emite el cobro pendiente y la saca de la cola", async () => {
    const pago = await cobrarLlegada(repo, "est-001", en("09:00", "2026-06-16"));
    expect(pago).toMatchObject({
      concepto: "recargo_llegada_jardin",
      monto: 5_000,
      estado: "pendiente",
    });
    expect(await llegadasPorDecidir(repo)).toEqual([]);
  });

  it("perdonarla deja rastro en cero", async () => {
    const pago = await perdonarLlegada(repo, "est-001");
    expect(pago).toMatchObject({ monto: 0, estado: "reembolsado" });
    expect(await llegadasPorDecidir(repo)).toEqual([]);
  });

  it("no se decide dos veces", async () => {
    await perdonarLlegada(repo, "est-001");
    await expect(cobrarLlegada(repo, "est-001")).rejects.toThrow(
      DecisionImposible,
    );
  });

  it("entre las 19:00 y las 21:00 no hay nada que decidir", async () => {
    montar({
      estadiasJardin: [
        { ...DE_NOCHE, inicioProgramado: en("20:48"), inicioReal: en("20:48") },
      ],
    });
    expect(await llegadasPorDecidir(repo)).toEqual([]);
    await expect(cobrarLlegada(repo, "est-001")).rejects.toThrow(
      DecisionImposible,
    );
  });

  it("mientras el perro sigue en la casa no se ofrece: la llegada se puede corregir", async () => {
    montar({
      estadiasJardin: [{ ...DE_NOCHE, finReal: undefined, estado: "presente" }],
    });
    expect(await llegadasPorDecidir(repo)).toEqual([]);
  });

  it("mira la llegada real, no la agendada", async () => {
    // Agendado a las 18:00, apareció a las 23:20.
    montar({
      estadiasJardin: [
        { ...DE_NOCHE, inicioProgramado: en("18:00"), inicioReal: en("23:20") },
      ],
    });
    const [llegada] = await llegadasPorDecidir(repo);
    expect(llegada.monto).toBe(12_000);
  });

  it("vale también para el hotel, con reserva", async () => {
    montar({ estadiasJardin: [], reservasHotel: [HOTEL_DE_NOCHE] });
    const [llegada] = await llegadasPorDecidir(repo);
    expect(llegada).toMatchObject({ linea: "hotel", monto: 8_000 });

    const pago = await cobrarLlegada(repo, "res-001");
    expect(pago.concepto).toBe("recargo_llegada_hotel");
  });

  it("en el hotel va junto al saldo, cada uno por lo suyo", async () => {
    montar({ estadiasJardin: [], reservasHotel: [HOTEL_DE_NOCHE] });
    const [dueno] = await cobrosPendientesPorCliente(repo);
    expect(dueno.pendientes.map((p) => p.tipo).sort()).toEqual([
      "llegada",
      "saldo_hotel",
    ]);
  });

  it("cobrarPendiente y perdonarPendiente la resuelven como a cualquiera", async () => {
    const [dueno] = await cobrosPendientesPorCliente(repo);
    const llegada = dueno.pendientes.find((p) => p.tipo === "llegada")!;
    const perdonada = await perdonarPendiente(repo, llegada);
    expect(perdonada.monto).toBe(0);

    const dia = dueno.pendientes.find((p) => p.tipo === "dia")!;
    await expect(perdonarPendiente(repo, dia)).rejects.toThrow(DecisionImposible);
    const cobrado = await cobrarPendiente(repo, dia, en("09:00", "2026-06-16"));
    expect(cobrado.monto).toBe(10_000);
  });
});
