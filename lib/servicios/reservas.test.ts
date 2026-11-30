import { beforeEach, describe, expect, it } from "vitest";
import { NEGOCIO } from "@/lib/config/negocio";
import type { DatosPatoteca } from "@/lib/data/seed";
import { crearAlmacenMemoria } from "@/lib/repo/almacen";
import { CLAVE_ALMACEN, crearRepositorioLocal } from "@/lib/repo/local";
import type { RepositorioPatoteca } from "@/lib/repo/tipos";
import { instanteEnHora } from "@/lib/utils/fecha";
import type {
  Cliente,
  EstadiaJardin,
  Perro,
  PlanComprado,
  Producto,
} from "@/lib/types";
import {
  agendarServicio,
  agendarServicios,
  comprarEnTienda,
  comprarPlanDeJardin,
  cotizarDiaJardin,
  cotizarReservaHotel,
  cotizarServicio,
  crearReservaHotel,
  diasConCupo,
  cancelarDiaDeJardin,
  ocupantesEnRango,
  reservarDiaJardin,
  simularCancelacionDeJardin,
  ReservaRechazada,
} from "./reservas";
import { marcarPagado } from "./cobranza";

const LUNES = "2026-06-15";
const en = (hora: string, dia = LUNES) => instanteEnHora(dia, hora);
/** Cuando se agenda: unos días antes. Un día que ya pasó no se agenda. */
const ANTES = en("10:00", "2026-06-10");

const CLIENTE: Cliente = {
  id: "cli-001",
  nombre: "Javiera",
  apellido: "Soto",
  email: "j@correo.cl",
  telefono: "+569 1111 1111",
  comuna: "Providencia",
  creadoEn: en("10:00", "2026-01-01"),
};

function perro(sobrescribir: Partial<Perro> = {}): Perro {
  return {
    id: "perro-001",
    clienteId: CLIENTE.id,
    nombre: "Pelusa",
    raza: "Quiltro",
    pesoKg: 12,
    sexo: "hembra",
    esterilizado: true,
    vacunas: NEGOCIO.admision.vacunasObligatorias.map((tipo) => ({
      tipo,
      fechaAplicacion: "2026-01-01",
      fechaVencimiento: "2027-01-01",
    })),
    desparasitadoHasta: "2027-01-01",
    sociable: true,
    diaDePrueba: { estado: "aprobado" },
    creadoEn: en("10:00", "2026-01-01"),
    ...sobrescribir,
  };
}

const PRODUCTO: Producto = {
  id: "prod-001",
  nombre: "Pelota resistente",
  descripcion: "Para mordedores",
  categoria: "juguete",
  precio: 7_990,
  stock: 3,
  activo: true,
};

let repo: RepositorioPatoteca;

function montar(datos: Partial<DatosPatoteca> = {}) {
  const almacen = crearAlmacenMemoria();
  almacen.escribir(CLAVE_ALMACEN, {
    hoy: LUNES,
    clientes: [CLIENTE],
    perros: [perro()],
    ...datos,
  } as DatosPatoteca);
  repo = crearRepositorioLocal({ almacen });
}

function llenarJardin(cantidad: number, dia = LUNES): EstadiaJardin[] {
  return Array.from({ length: cantidad }, (_, i) => ({
    id: `lleno-${i}`,
    clienteId: "cli-999",
    perroId: `otro-${i}`,
    fecha: dia,
    inicioProgramado: en("07:00", dia),
    finProgramado: en("19:00", dia),
    origen: "dia_suelto" as const,
    estado: "esperada" as const,
    creadaEn: en("10:00", "2026-06-01"),
  }));
}

/** Plan con saldo y vigente en el mes de las pruebas. */
const PLAN_VIGENTE: PlanComprado = {
  id: "pl-vigente",
  clienteId: CLIENTE.id,
  perroId: "perro-001",
  tipo: "dias",
  diasTotales: 10,
  diasUsados: 2,
  compradoEn: en("10:00", "2026-06-01"),
  venceEn: "2026-06-30",
  precio: 150_000,
};

beforeEach(() => montar());

describe("cotizar hotel", () => {
  it("cobra por noche y calcula el abono al reservar", async () => {
    const c = await cotizarReservaHotel(repo, {
      perroId: "perro-001",
      inicio: en("10:00"),
      fin: en("10:00", "2026-06-18"),
    });

    expect(c.cotizacion.total).toBe(72_000);
    expect(c.abono).toBe(72_000 * NEGOCIO.hotel.fraccionAbono);
    expect(c.sePuede).toBe(true);
  });

  it("un plan de jardín vigente no descuenta el hotel", async () => {
    const plan: PlanComprado = {
      id: "pl-1",
      clienteId: CLIENTE.id,
      perroId: "perro-001",
      tipo: "dias",
      diasTotales: 10,
      diasUsados: 0,
      compradoEn: en("10:00", "2026-06-01"),
      venceEn: "2026-06-30",
      precio: 150_000,
    };
    montar({ planes: [plan] });

    const c = await cotizarReservaHotel(repo, {
      perroId: "perro-001",
      inicio: en("10:00"),
      fin: en("10:00", "2026-06-18"),
    });

    expect(c.cotizacion.descuentos).toEqual([]);
    expect(c.cotizacion.total).toBe(72_000);
  });

  it("avisa cuando no cumple admisión", async () => {
    montar({ perros: [perro({ diaDePrueba: { estado: "pendiente" } })] });
    const c = await cotizarReservaHotel(repo, {
      perroId: "perro-001",
      inicio: en("10:00"),
      fin: en("10:00", "2026-06-18"),
    });
    expect(c.sePuede).toBe(false);
    expect(c.admision.problemas.map((p) => p.motivo)).toContain("dia_de_prueba");
  });

  it("avisa cuando no queda cupo", async () => {
    montar({ estadiasJardin: llenarJardin(25) });
    const c = await cotizarReservaHotel(repo, {
      perroId: "perro-001",
      inicio: en("10:00"),
      fin: en("18:00"),
    });
    expect(c.capacidad.hayCupo).toBe(false);
    expect(c.sePuede).toBe(false);
  });
});

describe("crear reserva de hotel", () => {
  it("deja la reserva por confirmar y el abono por pagar", async () => {
    const { reserva, abono } = await crearReservaHotel(repo, {
      perroId: "perro-001",
      inicio: en("10:00"),
      fin: en("10:00", "2026-06-18"),
    });

    expect(reserva.estado).toBe("pendiente");
    expect(reserva.abonoPagado).toBe(false);
    expect(abono.monto).toBe(72_000 * NEGOCIO.hotel.fraccionAbono);
    expect(abono.estado).toBe("pendiente");
    expect(abono.pagadoEn).toBeUndefined();
    expect(await repo.reservasHotel.listar()).toHaveLength(1);
  });

  it("marcar pagado el abono confirma la reserva", async () => {
    const { reserva, abono } = await crearReservaHotel(repo, {
      perroId: "perro-001",
      inicio: en("10:00"),
      fin: en("10:00", "2026-06-18"),
    });

    await marcarPagado(repo, abono.id, "transferencia");

    const confirmada = await repo.reservasHotel.obtener(reserva.id);
    expect(confirmada?.estado).toBe("confirmada");
    expect(confirmada?.abonoPagado).toBe(true);
  });

  it("una reserva por confirmar igual ocupa su cupo", async () => {
    await crearReservaHotel(repo, {
      perroId: "perro-001",
      inicio: en("10:00"),
      fin: en("10:00", "2026-06-18"),
    });

    const ocupantes = await ocupantesEnRango(repo, LUNES, LUNES);
    expect(ocupantes.some((o) => o.perroId === "perro-001")).toBe(true);
  });

  it("no crea nada si hay reparos, y dice cuáles", async () => {
    montar({ perros: [perro({ pesoKg: 30 })] });

    await expect(
      crearReservaHotel(repo, {
        perroId: "perro-001",
        inicio: en("10:00"),
        fin: en("10:00", "2026-06-18"),
      }),
    ).rejects.toThrow(ReservaRechazada);

    expect(await repo.reservasHotel.listar()).toHaveLength(0);
    expect(await repo.pagos.listar()).toHaveLength(0);
  });
});

describe("día de jardín", () => {
  it("cotiza la jornada completa como tramo largo", async () => {
    const c = await cotizarDiaJardin(repo, {
      perroId: "perro-001",
      fecha: LUNES,
    });
    expect(c.cotizacion.total).toBe(18_000);
    expect(c.sePuede).toBe(true);
  });

  it("con plan vigente la jornada sale en cero", async () => {
    montar({
      planes: [
        {
          id: "pl-1",
          clienteId: CLIENTE.id,
          perroId: "perro-001",
          tipo: "dias",
          diasTotales: 10,
          diasUsados: 0,
          compradoEn: en("10:00", "2026-06-01"),
          venceEn: "2026-06-30",
          precio: 150_000,
        },
      ],
    });

    const c = await cotizarDiaJardin(repo, {
      perroId: "perro-001",
      fecha: LUNES,
    });
    expect(c.planDisponible).not.toBeNull();
    expect(c.cotizacion.total).toBe(0);
  });

  it("agendar descuenta el día del plan", async () => {
    montar({
      planes: [
        {
          id: "pl-1",
          clienteId: CLIENTE.id,
          perroId: "perro-001",
          tipo: "dias",
          diasTotales: 10,
          diasUsados: 2,
          compradoEn: en("10:00", "2026-06-01"),
          venceEn: "2026-06-30",
          precio: 150_000,
        },
      ],
    });

    const { estadia, planUsado } = await reservarDiaJardin(repo, {
      perroId: "perro-001",
      fecha: LUNES,
    }, ANTES);

    expect(estadia.estado).toBe("esperada");
    expect(estadia.origen).toBe("plan");
    expect(planUsado?.diasUsados).toBe(3);
  });

  it("no deja agendar dos veces el mismo día", async () => {
    await reservarDiaJardin(repo, { perroId: "perro-001", fecha: LUNES }, ANTES);
    await expect(
      reservarDiaJardin(repo, { perroId: "perro-001", fecha: LUNES }, ANTES),
    ).rejects.toThrow(ReservaRechazada);
  });

  it("el día suelto se paga por adelantado, al agendarlo", async () => {
    const { pago, estadia } = await reservarDiaJardin(repo, {
      perroId: "perro-001",
      fecha: LUNES,
    }, ANTES);

    expect(pago?.concepto).toBe("dia_suelto");
    expect(pago?.monto).toBe(estadia.cotizacion?.total);
    expect(pago?.estado).toBe("pendiente");
    expect(await repo.pagos.listar()).toHaveLength(1);
  });

  it("con plan no cobra nada: el pack ya pagó el día", async () => {
    montar({ planes: [PLAN_VIGENTE] });
    const { pago, planUsado } = await reservarDiaJardin(repo, {
      perroId: "perro-001",
      fecha: LUNES,
    }, ANTES);

    expect(pago).toBeNull();
    expect(planUsado?.diasUsados).toBe(PLAN_VIGENTE.diasUsados + 1);
    expect(await repo.pagos.listar()).toHaveLength(0);
  });
});

describe("comprar plan", () => {
  it("cobra el plan por día y deja el cobro pendiente", async () => {
    const { plan, pago } = await comprarPlanDeJardin(
      repo,
      { perroId: "perro-001", tipo: "dias", dias: 12 },
      en("10:00"),
    );

    expect(plan.diasTotales).toBe(12);
    expect(plan.precio).toBe(168_000);
    expect(plan.venceEn).toBe("2026-06-30");
    // No hay pasarela: el dueño transfiere y Administración lo marca
    // pagado. Darlo por pagado al comprar era lo que en la nube fallaba.
    expect(pago.estado).toBe("pendiente");
    expect(pago.pagadoEn).toBeUndefined();
    expect(pago.monto).toBe(168_000);
  });

  it("el pase libre cuesta lo mismo sin importar los días", async () => {
    const { plan } = await comprarPlanDeJardin(
      repo,
      { perroId: "perro-001", tipo: "pase_libre" },
      en("10:00"),
    );
    expect(plan.precio).toBe(220_000);
  });

  it("comprar otro cierra el anterior", async () => {
    await comprarPlanDeJardin(
      repo,
      { perroId: "perro-001", tipo: "dias", dias: 5 },
      en("10:00"),
    );
    await comprarPlanDeJardin(
      repo,
      { perroId: "perro-001", tipo: "dias", dias: 20 },
      en("11:00"),
    );

    const planes = await repo.planes.listar();
    expect(planes).toHaveLength(2);
    expect(planes.filter((p) => !p.cerradoEn)).toHaveLength(1);
  });

  it("un perro sin día de prueba no puede comprar plan", async () => {
    montar({ perros: [perro({ diaDePrueba: { estado: "pendiente" } })] });
    await expect(
      comprarPlanDeJardin(repo, { perroId: "perro-001", tipo: "dias", dias: 5 }),
    ).rejects.toThrow(ReservaRechazada);
  });
});

/* Decidido el 11-11-2026: comprado no es activado. Hasta acá un plan se
   podía usar el mes entero con el cobro pendiente. */
describe("el plan queda por confirmar hasta que se paga", () => {
  const comprar = (dias = 10, cuando = ANTES) =>
    comprarPlanDeJardin(repo, { perroId: "perro-001", tipo: "dias", dias }, cuando);

  it("nace por confirmar, con su cobro pendiente", async () => {
    const { plan, pago } = await comprar();
    expect(plan.porConfirmar).toBe(true);
    expect(pago.estado).toBe("pendiente");
  });

  it("sin pagar no cubre el día: se cotiza suelto, y dice por qué", async () => {
    const { plan } = await comprar();
    const c = await cotizarDiaJardin(repo, { perroId: "perro-001", fecha: LUNES });

    expect(c.planDisponible).toBeNull();
    expect(c.planEsperandoPago?.id).toBe(plan.id);
    expect(c.cotizacion.total).toBe(18_000);
  });

  it("reservar ahora cobra el día y no toca el saldo del plan", async () => {
    const { plan } = await comprar();
    const r = await reservarDiaJardin(repo, { perroId: "perro-001", fecha: LUNES }, ANTES);

    expect(r.planUsado).toBeNull();
    expect(r.pago?.concepto).toBe("dia_suelto");
    expect((await repo.planes.obtener(plan.id))?.diasUsados).toBe(0);
  });

  // La pantalla ya no lo ofrece; esto es lo que frena a quien lo pida igual.
  it("la agenda rechaza usarlo aunque se lo pidan directo", async () => {
    const { plan } = await comprar();
    await expect(
      repo.agenda.agendarDiaConPlan(
        plan.id,
        { fecha: LUNES, inicio: en("09:00"), fin: en("17:00") },
        { lineas: [], total: 0 } as never,
        ANTES,
      ),
    ).rejects.toThrow(/por confirmar/);
    expect(await repo.estadiasJardin.listar()).toHaveLength(0);
  });

  it("marcar el cobro pagado lo activa", async () => {
    const { plan, pago } = await comprar();
    await marcarPagado(repo, pago.id, "transferencia", ANTES);

    expect((await repo.planes.obtener(plan.id))?.porConfirmar).toBe(false);
    const c = await cotizarDiaJardin(repo, { perroId: "perro-001", fecha: LUNES });
    expect(c.planDisponible?.id).toBe(plan.id);
    expect(c.planEsperandoPago).toBeNull();
    expect(c.cotizacion.total).toBe(0);

    const r = await reservarDiaJardin(repo, { perroId: "perro-001", fecha: LUNES }, ANTES);
    expect(r.planUsado?.diasUsados).toBe(1);
  });

  it("pagar otro cobro no activa nada", async () => {
    const { plan } = await comprar();
    const dia = await reservarDiaJardin(repo, { perroId: "perro-001", fecha: LUNES }, ANTES);
    await marcarPagado(repo, dia.pago!.id, "transferencia", ANTES);
    expect((await repo.planes.obtener(plan.id))?.porConfirmar).toBe(true);
  });

  // "Mejor diez días que cinco", antes de transferir: no debe dos planes.
  it("cambiar de plan antes de pagar anula el cobro del primero", async () => {
    const primero = await comprar(5);
    const segundo = await comprar(10, en("11:00", "2026-06-10"));

    const pagos = await repo.pagos.porCliente("cli-001");
    const delPrimero = pagos.find((g) => g.id === primero.pago.id)!;
    expect(delPrimero).toMatchObject({ estado: "reembolsado", monto: 0 });
    expect(pagos.filter((g) => g.estado === "pendiente").map((g) => g.id)).toEqual([
      segundo.pago.id,
    ]);
    expect((await repo.planes.obtener(primero.plan.id))?.cerradoEn).toBeDefined();
  });

  // El que sí se pagó es plata que entró: comprar otro lo cierra, no lo borra.
  it("pero no toca el cobro de un plan que ya se pagó", async () => {
    const primero = await comprar(5);
    await marcarPagado(repo, primero.pago.id, "transferencia", ANTES);
    await comprar(10, en("11:00", "2026-06-10"));

    const pagos = await repo.pagos.porCliente("cli-001");
    expect(pagos.find((g) => g.id === primero.pago.id)).toMatchObject({
      estado: "pagado",
      monto: 75_000,
    });
  });

  // Los que renueva la cuenta del día 1 y los de antes del campo valen ya.
  it("un plan sin la marca se usa como siempre", async () => {
    montar({ planes: [PLAN_VIGENTE] });
    const c = await cotizarDiaJardin(repo, { perroId: "perro-001", fecha: LUNES });
    expect(c.planDisponible?.id).toBe(PLAN_VIGENTE.id);
    expect(c.planEsperandoPago).toBeNull();
  });
});

describe("servicios spot", () => {
  it("el baño express no lleva descuento aunque el cliente sea activo", async () => {
    montar({ estadiasJardin: [] });
    const c = await cotizarServicio(repo, {
      perroId: "perro-001",
      fechaHora: en("11:00"),
      tipo: "spa",
      nivelSpa: "peloCorto",
    });
    expect(c.total).toBe(25_000);
  });

  it("el traslado usa la matriz de tramo y horario", async () => {
    const normal = await cotizarServicio(repo, {
      perroId: "perro-001",
      fechaHora: en("13:00"),
      tipo: "traslado",
      km: 8,
    });
    const punta = await cotizarServicio(repo, {
      perroId: "perro-001",
      fechaHora: en("18:00"),
      tipo: "traslado",
      km: 8,
    });
    expect(normal.total).toBe(12_000);
    expect(punta.total).toBe(15_000);
  });
});

describe("tienda", () => {
  it("cobra la orden y descuenta stock", async () => {
    montar({ productos: [PRODUCTO] });
    const { orden, pago } = await comprarEnTienda(repo, CLIENTE.id, [
      { productoId: "prod-001", cantidad: 2 },
    ]);

    expect(orden.total).toBe(15_980);
    // Nace pendiente como todo lo demás: se transfiere y Administración la
    // marca pagada. Antes nacía "pagada" por un Webpay que no existe.
    expect(orden.estado).toBe("pendiente");
    expect(pago.estado).toBe("pendiente");
    expect(pago.concepto).toBe("tienda");
    expect((await repo.productos.obtener("prod-001"))!.stock).toBe(1);
  });

  // Un script podía vaciar la vitrina con órdenes que nadie paga. Con tres
  // sin pagar, la siguiente espera a que se concilie alguna.
  it("con tres compras sin pagar, la cuarta espera", async () => {
    montar({ productos: [{ ...PRODUCTO, stock: 50 }] });
    for (let i = 0; i < NEGOCIO.tienda.ordenesSinPagarMaximas; i += 1) {
      await comprarEnTienda(repo, CLIENTE.id, [
        { productoId: "prod-001", cantidad: 1 },
      ]);
    }

    const rechazo = await comprarEnTienda(repo, CLIENTE.id, [
      { productoId: "prod-001", cantidad: 1 },
    ]).catch((e) => e);

    expect(rechazo).toBeInstanceOf(ReservaRechazada);
    expect((rechazo as ReservaRechazada).motivos.join(" ")).toContain("pendientes de pago");
    expect((await repo.productos.obtener("prod-001"))!.stock).toBe(
      50 - NEGOCIO.tienda.ordenesSinPagarMaximas,
    );
  });

  it("si no alcanza el stock compra lo que hay y lo avisa", async () => {
    montar({ productos: [PRODUCTO] });
    const { orden, ajustados } = await comprarEnTienda(repo, CLIENTE.id, [
      { productoId: "prod-001", cantidad: 10 },
    ]);

    expect(orden.items[0].cantidad).toBe(3);
    expect(ajustados[0]).toContain("quedaban 3");
  });

  it("sin stock de nada, no crea la orden", async () => {
    montar({ productos: [{ ...PRODUCTO, stock: 0 }] });
    await expect(
      comprarEnTienda(repo, CLIENTE.id, [
        { productoId: "prod-001", cantidad: 1 },
      ]),
    ).rejects.toThrow(ReservaRechazada);
    expect(await repo.ordenes.listar()).toHaveLength(0);
  });
});

describe("diasConCupo", () => {
  it("marca en cero los días llenos", async () => {
    montar({ estadiasJardin: llenarJardin(25) });
    const libres = await diasConCupo(repo, LUNES, "2026-06-16");
    expect(libres[LUNES]).toBe(0);
    expect(libres["2026-06-16"]).toBe(25);
  });
});

describe("cancelar un día de jardín", () => {
  const MANANA = "2026-06-16";

  async function agendarYCancelar(ahora: string) {
    const { estadia } = await reservarDiaJardin(repo, {
      perroId: "perro-001",
      fecha: MANANA,
    }, ANTES);
    return cancelarDiaDeJardin(repo, estadia.id, ahora);
  }

  it("con aviso suficiente anula el cobro, sin borrarlo", async () => {
    const { devolucion } = await agendarYCancelar(en("08:00", "2026-06-14"));

    expect(devolucion.devuelve).toBe(true);
    const [pago] = await repo.pagos.listar();
    // Marcado reembolsado en cero y no borrado: la cobranza del mes tiene
    // que poder explicar por qué ese día no se cobró.
    expect(pago.monto).toBe(0);
    expect(pago.estado).toBe("reembolsado");
    expect(await repo.pagos.porCobrar()).toEqual([]);
  });

  it("deja el día cancelado y libera el cupo", async () => {
    const { estadia } = await agendarYCancelar(en("08:00", "2026-06-14"));
    expect(estadia.estado).toBe("cancelada");
  });

  it("sobre la hora el día se pierde: el cobro queda en pie", async () => {
    const { devolucion } = await agendarYCancelar(en("20:00", "2026-06-15"));

    expect(devolucion.devuelve).toBe(false);
    const [pago] = await repo.pagos.listar();
    expect(pago.monto).toBeGreaterThan(0);
    expect(pago.estado).toBe("pendiente");
  });

  it("con plan y aviso suficiente el día vuelve al pack", async () => {
    montar({ planes: [PLAN_VIGENTE] });
    const { estadia } = await reservarDiaJardin(repo, {
      perroId: "perro-001",
      fecha: MANANA,
    }, ANTES);
    expect((await repo.planes.obtener(PLAN_VIGENTE.id))!.diasUsados).toBe(
      PLAN_VIGENTE.diasUsados + 1,
    );

    const { planDevuelto } = await cancelarDiaDeJardin(
      repo,
      estadia.id,
      en("08:00", "2026-06-14"),
    );
    expect(planDevuelto?.diasUsados).toBe(PLAN_VIGENTE.diasUsados);
  });

  it("con plan y sobre la hora el día del pack se pierde", async () => {
    // Sin esto cancelar tarde con plan saldría gratis, y entonces no hay
    // política: sería un cupo tomado toda la semana sin costo.
    montar({ planes: [PLAN_VIGENTE] });
    const { estadia } = await reservarDiaJardin(repo, {
      perroId: "perro-001",
      fecha: MANANA,
    }, ANTES);

    const { planDevuelto } = await cancelarDiaDeJardin(
      repo,
      estadia.id,
      en("20:00", "2026-06-15"),
    );
    expect(planDevuelto).toBeNull();
    expect((await repo.planes.obtener(PLAN_VIGENTE.id))!.diasUsados).toBe(
      PLAN_VIGENTE.diasUsados + 1,
    );
  });

  it("no se cancela dos veces", async () => {
    const { estadia } = await reservarDiaJardin(repo, {
      perroId: "perro-001",
      fecha: MANANA,
    }, ANTES);
    await cancelarDiaDeJardin(repo, estadia.id, en("08:00", "2026-06-14"));
    await expect(
      cancelarDiaDeJardin(repo, estadia.id, en("09:00", "2026-06-14")),
    ).rejects.toThrow(ReservaRechazada);
  });

  it("un día que ya terminó no se cancela, y dice eso y no otra cosa", async () => {
    // Pasó en producción: un ingreso sin reserva ya cerrado aparecía en
    // "Lo que viene", y al intentar cancelarlo el motivo decía que el perro
    // estaba en la casa.
    const { estadia } = await reservarDiaJardin(repo, {
      perroId: "perro-001",
      fecha: MANANA,
    }, ANTES);
    await repo.estadiasJardin.actualizar(estadia.id, { estado: "finalizada" });

    const intento = cancelarDiaDeJardin(repo, estadia.id, en("08:00", "2026-06-14"));
    await expect(intento).rejects.toThrow(ReservaRechazada);
    await expect(intento).rejects.toMatchObject({
      motivos: ["Ese día ya terminó."],
    });
  });
});

describe("devolver la plata cuando ya estaba pagada", () => {
  const MANANA = "2026-06-16";
  const CUENTA = {
    titular: "Javiera Soto",
    rut: "11.111.111-1",
    banco: "Banco de Chile",
    tipoDeCuenta: "Cuenta corriente",
    numero: "00012345678",
  };

  async function agendarYPagar() {
    const { estadia, pago } = await reservarDiaJardin(repo, {
      perroId: "perro-001",
      fecha: MANANA,
    }, ANTES);
    await repo.pagos.actualizar(pago!.id, {
      estado: "pagado",
      metodo: "transferencia",
      pagadoEn: en("10:00", "2026-06-13"),
    });
    return estadia;
  }

  it("si no alcanzó a pagar, no hay nada que transferir", async () => {
    // Anular un cobro pendiente YA es la devolución. Prometerle una
    // transferencia a alguien que nunca pagó es prometerle algo que no va a
    // llegar nunca.
    const { estadia } = await reservarDiaJardin(repo, {
      perroId: "perro-001",
      fecha: MANANA,
    }, ANTES);
    const { aDevolver } = await cancelarDiaDeJardin(
      repo,
      estadia.id,
      en("08:00", "2026-06-14"),
    );
    expect(aDevolver).toBe(0);
  });

  it("si pagó, queda el monto por devolver y el cobro lo conserva", async () => {
    const estadia = await agendarYPagar();
    const { aDevolver } = await cancelarDiaDeJardin(
      repo,
      estadia.id,
      en("08:00", "2026-06-14"),
      CUENTA,
    );

    expect(aDevolver).toBeGreaterThan(0);
    const [pago] = await repo.pagos.listar();
    expect(pago.estado).toBe("reembolsado");
    // El monto se conserva porque ES lo que se le debe, no se pone en cero.
    expect(pago.monto).toBe(aDevolver);
    expect(pago.devolucionTransferidaEn).toBeUndefined();
  });

  it("guarda los datos en la ficha para no volver a pedirlos", async () => {
    const estadia = await agendarYPagar();
    await cancelarDiaDeJardin(repo, estadia.id, en("08:00", "2026-06-14"), CUENTA);

    const cliente = await repo.clientes.obtener(CLIENTE.id);
    expect(cliente?.datosBancarios?.numero).toBe("00012345678");
  });

  it("fuera de plazo no se devuelve nada, aunque haya pagado", async () => {
    const estadia = await agendarYPagar();
    const { aDevolver } = await cancelarDiaDeJardin(
      repo,
      estadia.id,
      en("20:00", "2026-06-15"),
      CUENTA,
    );

    expect(aDevolver).toBe(0);
    const [pago] = await repo.pagos.listar();
    expect(pago.estado).toBe("pagado");
  });

  it("simular no cancela nada, solo dice qué pasaría", async () => {
    const estadia = await agendarYPagar();

    const dentro = await simularCancelacionDeJardin(
      repo,
      estadia.id,
      en("08:00", "2026-06-14"),
    );
    expect(dentro.devolucion.devuelve).toBe(true);
    expect(dentro.aDevolver).toBeGreaterThan(0);

    const fuera = await simularCancelacionDeJardin(
      repo,
      estadia.id,
      en("20:00", "2026-06-15"),
    );
    expect(fuera.devolucion.devuelve).toBe(false);
    expect(fuera.aDevolver).toBe(0);

    // Y nada de eso tocó la estadía.
    expect((await repo.estadiasJardin.obtener(estadia.id))!.estado).toBe(
      "esperada",
    );
  });
});

describe("Administración se entera de la cancelación", () => {
  const MANANA = "2026-06-16";

  async function cancelar(ahora: string, pagar = false) {
    const { estadia, pago } = await reservarDiaJardin(repo, {
      perroId: "perro-001",
      fecha: MANANA,
    }, ANTES);
    if (pagar) {
      await repo.pagos.actualizar(pago!.id, {
        estado: "pagado",
        pagadoEn: en("10:00", "2026-06-13"),
      });
    }
    await cancelarDiaDeJardin(repo, estadia.id, ahora);
    const [aviso] = await repo.notificaciones.listar();
    return aviso;
  }

  it("deja un aviso con quién, qué perro y qué día", async () => {
    // Sin esto la cancelación es invisible: el día desaparece del calendario
    // y nadie se entera de quién avisó ni cuándo.
    const aviso = await cancelar(en("08:00", "2026-06-14"));

    expect(aviso.titulo).toContain("canceló el día de");
    expect(aviso.perroId).toBe("perro-001");
    expect(aviso.leida).toBe(false);
    expect(aviso.cambios.map((c) => c.campo)).toEqual(["Día", "Aviso", "Cobro"]);
  });

  it("dice con cuánta anticipación avisó", async () => {
    // Un cupo que se libera con dos días es otra cosa que uno que se libera
    // a las nueve de la noche.
    const aviso = await cancelar(en("08:00", "2026-06-14"));
    expect(aviso.cambios.find((c) => c.campo === "Aviso")?.despues).toContain("h antes");
  });

  it("distingue los tres finales del cobro", async () => {
    const anulado = await cancelar(en("08:00", "2026-06-14"));
    expect(anulado.cambios.find((c) => c.campo === "Cobro")?.despues)
      .toBe("anulado, no alcanzó a pagarlo");

    montar();
    const porDevolver = await cancelar(en("08:00", "2026-06-14"), true);
    expect(porDevolver.cambios.find((c) => c.campo === "Cobro")?.despues)
      .toContain("hay que devolverle");

    montar();
    const fueraDePlazo = await cancelar(en("20:00", "2026-06-15"));
    expect(fueraDePlazo.cambios.find((c) => c.campo === "Cobro")?.despues)
      .toBe("se mantiene, canceló fuera de plazo");
  });

  it("los hechos van sin 'antes', porque no son un cambio", async () => {
    // El día y la anticipación no cambiaron de un valor a otro: son datos.
    const aviso = await cancelar(en("08:00", "2026-06-14"));
    for (const cambio of aviso.cambios) {
      expect(cambio.antes).toBeUndefined();
    }
  });
});


describe("agendar servicios", () => {
  const PEDIDO = { perroId: "perro-001", fechaHora: en("11:00"), tipo: "spa" as const };

  // El precio del afiche depende del pelo y del peso, que se verifican con
  // el perro acá, así que la pantalla promete que la casa confirma el
  // valor. Un cobro ya emitido por un monto exacto contradiría esa promesa.
  it("nace por confirmar y SIN cobro", async () => {
    const servicio = await agendarServicio(repo, PEDIDO, ANTES);

    expect(servicio.estado).toBe("por_confirmar");
    expect(await repo.pagos.listar()).toEqual([]);
  });

  it("guarda la cotización que vio el dueño", async () => {
    const servicio = await agendarServicio(
      repo,
      { ...PEDIDO, nivelSpa: "peloLargo" },
      ANTES,
    );

    expect(servicio.cotizacion.total).toBeGreaterThan(0);
    expect(servicio.nivelSpa).toBe("peloLargo");
  });

  it("el carrito agenda todos y ninguno queda cobrado", async () => {
    const agendados = await agendarServicios(
      repo,
      [
        PEDIDO,
        { perroId: "perro-001", fechaHora: en("09:00"), tipo: "paseo", duracionMin: 30 },
        { perroId: "perro-001", fechaHora: en("18:00"), tipo: "traslado", km: 4 },
      ],
      ANTES,
    );

    expect(agendados).toHaveLength(3);
    expect(agendados.map((s) => s.tipo)).toEqual(["spa", "paseo", "traslado"]);
    expect(agendados.every((s) => s.estado === "por_confirmar")).toBe(true);
    expect(await repo.pagos.listar()).toEqual([]);
  });

  // Cada ítem del carrito lleva SU hora: si todos cayeran en la misma, un
  // baño del sábado y un traslado del lunes serían el mismo momento.
  it("cada uno conserva su propia hora", async () => {
    const agendados = await agendarServicios(
      repo,
      [
        { ...PEDIDO, fechaHora: en("09:00") },
        { ...PEDIDO, fechaHora: en("17:00") },
      ],
      ANTES,
    );

    expect(agendados.map((s) => s.fechaHora)).toEqual([en("09:00"), en("17:00")]);
  });
});


/**
 * El precio lo pone la regla, no el que llama.
 *
 * `repo.agenda` recibe la cotización que vio el dueño y la compara con la
 * suya: si no calzan, rechaza. Es la gemela local de lo que hace la base, y
 * lo que impide que una cotización tocada en el camino se convierta en un
 * cobro de $0.
 */
describe("la agenda no acepta una cotización tocada", () => {
  const horario = { fecha: LUNES, inicio: en("08:00"), fin: en("18:00") };

  it("un día suelto a otro precio no calza", async () => {
    const buena = await cotizarDiaJardin(repo, { perroId: "perro-001", fecha: LUNES });

    await expect(
      repo.agenda.agendarDiaSuelto(
        "perro-001",
        horario,
        { ...buena.cotizacion, total: 0 },
        ANTES,
      ),
    ).rejects.toThrow("no calza");
    expect(await repo.pagos.listar()).toEqual([]);
  });

  it("y al precio de la regla sí entra, con su cobro", async () => {
    const buena = await cotizarDiaJardin(repo, { perroId: "perro-001", fecha: LUNES });

    const { estadia, pago } = await repo.agenda.agendarDiaSuelto(
      "perro-001",
      horario,
      buena.cotizacion,
      ANTES,
    );

    expect(estadia.estado).toBe("esperada");
    expect(pago.monto).toBe(buena.cotizacion.total);
    expect(pago.estado).toBe("pendiente");
  });

  it("una reserva de hotel con el abono tocado no calza", async () => {
    const pedido = {
      inicio: en("10:00"),
      fin: en("10:00", "2026-06-18"),
      paseosContratados: 0,
      paseosCortosContratados: 0,
    };
    const buena = await cotizarReservaHotel(repo, { perroId: "perro-001", ...pedido });

    await expect(
      repo.agenda.reservarHotel(
        "perro-001",
        pedido,
        { ...buena.cotizacion, abono: 1 },
        ANTES,
      ),
    ).rejects.toThrow("no calza");
    expect(await repo.reservasHotel.listar()).toEqual([]);
  });

  it("un segundo perro cancelado ya no descuenta", async () => {
    // La hermana tenía el día y lo canceló: no es un perro comprometido.
    montar({
      perros: [perro(), perro({ id: "perro-002", nombre: "Chispa" })],
      estadiasJardin: [
        {
          id: "hermana",
          clienteId: CLIENTE.id,
          perroId: "perro-002",
          fecha: LUNES,
          inicioProgramado: en("08:00"),
          finProgramado: en("18:00"),
          origen: "dia_suelto",
          estado: "cancelada",
          creadaEn: ANTES,
        },
      ],
    });

    const c = await cotizarDiaJardin(repo, { perroId: "perro-001", fecha: LUNES });
    expect(c.cotizacion.descuentos).toEqual([]);
  });
});
