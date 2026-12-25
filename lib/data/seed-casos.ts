/**
 * Los casos de prueba del prototipo: diez clientes armados a mano.
 *
 * El seed de `seed.ts` es una HISTORIA: 40 clientes y 60 días sorteados,
 * para que el tablero se vea como el de un negocio de verdad. Sirve para
 * mirar los números y no para probar: para encontrar un día de prueba por
 * evaluar hay que buscarlo entre cincuenta perros, y algunas situaciones no
 * salen nunca porque el azar no las sortea.
 *
 * Acá cada cliente es una situación elegida a propósito, y `casos` guarda la
 * línea que el selector de ingreso muestra bajo su nombre: quien abre la
 * demo sabe con quién entrar para probar qué. Las situaciones están
 * repartidas entre los diez para que ninguno quede como un cajón de sastre,
 * y casi todas aparecen en la cola o la pantalla que las atiende (el
 * veredicto del día de prueba, los cobros por decidir, lo que hay que
 * devolver), que es lo que `seed-casos.test.ts` verifica.
 *
 * Todo se cuenta en días desde `hoy` ("ayer", "en tres días") para que los
 * casos sigan siendo los mismos el día que se regenere. Lo que depende del
 * día de la semana —los planes valen de lunes a viernes— se resuelve
 * buscando el día hábil más cercano, no suponiendo que hoy es martes.
 *
 * Los precios no se escriben: salen de `lib/rules`, igual que en el otro
 * seed, así que los datos cuadran con las reglas aunque cambien.
 */

import { NEGOCIO } from "@/lib/config/negocio";
import {
  ADMIN_DEL_PROTOTIPO,
  NOTAS_REPORTE,
  PRODUCTOS,
  STAFF,
  idDeStaff,
} from "@/lib/data/catalogos";
import type { DatosPatoteca } from "@/lib/data/seed";
import { armarMensajesDeReporte } from "@/lib/integraciones/mensajeria/armado";
import { configuracionPorDefecto } from "@/lib/rules/alta-perro";
import { sumarMeses, vigenciaAntiparasitario } from "@/lib/rules/perro";
import { crearPlanComprado, elegirPlanParaUsar } from "@/lib/rules/planes";
import { calcularPrecioHotel } from "@/lib/rules/precio-hotel";
import {
  calcularPrecioJardin,
  calcularRecargoFueraDeHorario,
} from "@/lib/rules/precio-jardin";
import {
  cotizarPaseo,
  cotizarSpa,
  cotizarTraslado,
} from "@/lib/rules/servicios";
import { describirAviso } from "@/lib/servicios/avisos";
import {
  diaDeSemana,
  esFinDeSemana,
  fechaISO,
  formatearFechaCorta,
  hoyISO,
  instanteEnHora,
  primerDiaDelMes,
  sumarDias,
  ultimoDiaDelMes,
} from "@/lib/utils/fecha";
import { formatearCLP } from "@/lib/utils/moneda";
import type {
  Antiparasitario,
  Cliente,
  EstadiaJardin,
  EstadoEstadia,
  EstadoPago,
  EstadoReserva,
  FechaISO,
  ID,
  Incidente,
  InstanteISO,
  MensajeSaliente,
  MetodoPago,
  Notificacion,
  OrdenTienda,
  Pago,
  Perro,
  PlanComprado,
  Producto,
  Reporte,
  ReservaHotel,
  ServicioAgendado,
  Suscripcion,
  TareaDiaria,
  Turno,
  Vacuna,
} from "@/lib/types";

/** Cuántos días hacia atrás llega el movimiento de los clientes de siempre. */
export const DIAS_DE_HISTORIA_DE_LOS_CASOS = 28;

/** Una hora del día, como se escribe: "07:45". */
type Hora = string;

export function generarSeedDeCasos(hoy: FechaISO = hoyISO()): DatosPatoteca {
  /* ── Herramientas ───────────────────────────────────────────────── */

  /** El día que queda a `n` días de hoy. */
  const d = (n: number): FechaISO => sumarDias(hoy, n);
  /** Esa hora de ese día, en Santiago. */
  const a = (n: number, hora: Hora): InstanteISO => instanteEnHora(d(n), hora);

  /**
   * El último día hábil en o antes de `n`. Para lo que pasó "hace unas dos
   * semanas" con un perro que solo viene de lunes a viernes.
   */
  const habilHasta = (n: number): number => {
    let k = n;
    while (esFinDeSemana(d(k))) k -= 1;
    return k;
  };

  const contadores = new Map<string, number>();
  /** Ids con la misma forma que los del repositorio: `cli-001`. */
  const nuevoId = (prefijo: string): ID => {
    const n = (contadores.get(prefijo) ?? 0) + 1;
    contadores.set(prefijo, n);
    return `${prefijo}-${String(n).padStart(3, "0")}`;
  };

  /** Elige de una lista según un número, para variar sin azar. */
  const variar = <T,>(n: number, opciones: readonly T[]): T =>
    opciones[((n % opciones.length) + opciones.length) % opciones.length];

  /* ── Clientes ───────────────────────────────────────────────────── */

  const clientes: Cliente[] = [];
  const casos: Record<ID, string> = {};

  const cliente = (
    datos: Omit<Cliente, "id" | "email" | "creadoEn"> & {
      haceDias: number;
      caso: string;
    },
  ): Cliente => {
    const { haceDias, caso, ...resto } = datos;
    const sinTildes = (s: string) =>
      s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    const nuevo: Cliente = {
      id: nuevoId("cli"),
      ...resto,
      email: `${sinTildes(resto.nombre)}.${sinTildes(resto.apellido)}@correo.cl`,
      creadoEn: a(-haceDias, "19:30"),
    };
    clientes.push(nuevo);
    casos[nuevo.id] = caso;
    return nuevo;
  };

  /* ── Perros ─────────────────────────────────────────────────────── */

  const perros: Perro[] = [];

  /** Las tres vacunas, todas venciendo `n` días desde hoy (negativo: vencidas). */
  const vacunasQueVencenEn = (n: number): Vacuna[] =>
    NEGOCIO.admision.vacunasObligatorias.map((tipo) => {
      const fechaVencimiento = d(n);
      return {
        tipo,
        fechaAplicacion: sumarMeses(
          fechaVencimiento,
          -NEGOCIO.admision.duracionVacunasMeses[tipo],
        ),
        fechaVencimiento,
      };
    });

  /** El antiparasitario que se dio hace `haceDias`, de 1 o 3 meses. */
  const antiparasitario = (
    haceDias: number,
    mesesDeDuracion: number,
    marca = "Bravecto",
  ): { antiparasitario: Antiparasitario; desparasitadoHasta: FechaISO } => {
    const dado: Antiparasitario = {
      ultimaAplicacion: d(-haceDias),
      mesesDeDuracion,
      marca,
    };
    return { antiparasitario: dado, desparasitadoHasta: vigenciaAntiparasitario(dado) };
  };

  const perro = (
    datos: Pick<Perro, "clienteId" | "nombre" | "raza" | "pesoKg" | "sexo"> &
      Partial<Omit<Perro, "id" | "creadoEn">> & { haceDias: number },
  ): Perro => {
    const { haceDias, ...resto } = datos;
    const nuevo: Perro = {
      id: nuevoId("perro"),
      esterilizado: true,
      fechaNacimiento: sumarMeses(hoy, -40),
      vacunas: vacunasQueVencenEn(210),
      ...antiparasitario(25, 3),
      sociable: true,
      diaDePrueba: { estado: "aprobado", fecha: d(-200) },
      alimentacion: {
        marca: "Proplan",
        unidad: "taza",
        raciones: [{ cantidad: 1, comidas: ["almuerzo"] }],
      },
      alergias: { tiene: false },
      ...resto,
      creadoEn: a(-haceDias, "19:40"),
    };
    perros.push(nuevo);
    return nuevo;
  };

  /* ── Plata ──────────────────────────────────────────────────────── */

  const pagos: Pago[] = [];

  const cobro = (datos: {
    clienteId: ID;
    concepto: Pago["concepto"];
    referenciaId?: ID;
    monto: number;
    estado: EstadoPago;
    emitidoEn: InstanteISO;
    venceEn?: FechaISO;
    /** Solo si quedó pagado: cuándo y cómo. */
    pagadoEn?: InstanteISO;
    metodo?: MetodoPago;
  }): Pago => {
    const pagado = datos.estado === "pagado" || (datos.estado === "reembolsado" && datos.monto > 0);
    const nuevo: Pago = {
      id: nuevoId("pago"),
      ...datos,
      metodo: pagado ? (datos.metodo ?? "transferencia") : undefined,
      pagadoEn: pagado ? (datos.pagadoEn ?? datos.emitidoEn) : undefined,
    };
    pagos.push(nuevo);
    return nuevo;
  };

  /* ── Planes ─────────────────────────────────────────────────────── */

  const planes: PlanComprado[] = [];
  const suscripciones: Suscripcion[] = [];

  const plan = (datos: {
    perro: Perro;
    tipo: PlanComprado["tipo"];
    dias?: number;
    compradoEn: InstanteISO;
    porConfirmar?: boolean;
    suscripcionId?: ID;
  }): PlanComprado => {
    const nuevo = crearPlanComprado({
      id: nuevoId("plan"),
      clienteId: datos.perro.clienteId,
      perroId: datos.perro.id,
      tipo: datos.tipo,
      dias: datos.dias,
      compradoEn: datos.compradoEn,
      porConfirmar: datos.porConfirmar,
      suscripcionId: datos.suscripcionId,
    });
    planes.push(nuevo);
    cobro({
      clienteId: nuevo.clienteId,
      concepto: "plan",
      referenciaId: nuevo.id,
      monto: nuevo.precio,
      // Comprado no es activado: el que está por confirmar espera que
      // Administración marque su cobro pagado.
      estado: datos.porConfirmar ? "pendiente" : "pagado",
      emitidoEn: nuevo.compradoEn,
      venceEn: nuevo.venceEn,
    });
    return nuevo;
  };

  /* ── Jardín ─────────────────────────────────────────────────────── */

  const estadiasJardin: EstadiaJardin[] = [];

  /** Cuántos perros de este dueño ya tienen día ahí: el segundo va con -20%. */
  const indiceDelPerro = (perro: Perro, fecha: FechaISO): number =>
    new Set(
      estadiasJardin
        .filter(
          (e) =>
            e.clienteId === perro.clienteId &&
            e.fecha === fecha &&
            e.perroId !== perro.id &&
            e.estado !== "cancelada" &&
            e.origen !== "dia_de_prueba",
        )
        .map((e) => e.perroId),
    ).size;

  /**
   * Un día de jardín.
   *
   * La cotización mira las horas reales cuando las hay, como el retiro que
   * vuelve a cotizar; el cobro del día es la jornada sin el recargo, porque
   * el recargo es otro cobro y lo decide Administración.
   */
  const diaDeJardin = (datos: {
    perro: Perro;
    dia: number;
    desde: Hora;
    hasta: Hora;
    llego?: Hora;
    salio?: Hora;
    /** Si el equipo marcó la llegada más tarde de lo que pasó. */
    marcoLlegada?: Hora;
    quienMarco?: string;
    estado: EstadoEstadia;
    origen?: EstadiaJardin["origen"];
    /** Por omisión, el plan si tiene uno que sirva ese día. */
    sinPlan?: boolean;
    /** Qué pasó con el cobro del día. `ninguno`: nadie lo emitió. */
    cobroDelDia?: EstadoPago | "ninguno";
    /** Cuántos días antes se agendó. */
    agendadoAntes?: number;
    /** Un retiro tarde que Administración ya decidió. Sin esto queda en la cola. */
    recargo?: "perdonado" | "cobrado";
  }): EstadiaJardin => {
    const fecha = d(datos.dia);
    const inicioProgramado = a(datos.dia, datos.desde);
    const finProgramado = a(datos.dia, datos.hasta);
    const inicioReal = datos.llego ? a(datos.dia, datos.llego) : undefined;
    const finReal = datos.salio ? a(datos.dia, datos.salio) : undefined;

    const planDelDia =
      datos.origen === "dia_de_prueba" || datos.sinPlan
        ? null
        : elegirPlanParaUsar(
            // Un plan no se usa antes de comprarlo: el de este mes no cubre
            // los días del anterior.
            planes.filter(
              (p) =>
                p.perroId === datos.perro.id &&
                fechaISO(p.compradoEn) <= fecha,
            ),
            datos.perro.id,
            fecha,
          );
    const origen = datos.origen ?? (planDelDia ? "plan" : "dia_suelto");
    if (planDelDia) planDelDia.diasUsados += 1;

    const cotizacion = calcularPrecioJardin({
      inicio: inicioReal ?? inicioProgramado,
      fin: finReal ?? finProgramado,
      origen,
      // El día de prueba es la evaluación de UN perro: no lleva el descuento
      // de segundo perro aunque venga un hermano ese día.
      indicePerro:
        origen === "dia_de_prueba" ? 0 : indiceDelPerro(datos.perro, fecha),
    });

    const agendado = a(datos.dia - (datos.agendadoAntes ?? 2), "20:15");
    const quien = datos.quienMarco ? idDeStaff(datos.quienMarco) : undefined;
    const estadia: EstadiaJardin = {
      id: nuevoId("est"),
      clienteId: datos.perro.clienteId,
      perroId: datos.perro.id,
      fecha,
      inicioProgramado,
      finProgramado,
      inicioReal,
      finReal,
      inicioMarcadoEn: inicioReal
        ? datos.marcoLlegada
          ? a(datos.dia, datos.marcoLlegada)
          : inicioReal
        : undefined,
      inicioMarcadoPor: inicioReal ? quien : undefined,
      finMarcadoEn: finReal,
      finMarcadoPor: finReal ? quien : undefined,
      origen,
      planId: planDelDia?.id,
      estado: datos.estado,
      cotizacion,
      creadaEn: datos.agendadoAntes === 0 && inicioReal ? inicioReal : agendado,
    };
    estadiasJardin.push(estadia);

    const recargo = finReal
      ? calcularRecargoFueraDeHorario(
          inicioReal ?? inicioProgramado,
          finReal,
          origen,
        ).monto
      : 0;
    const jornada = cotizacion.total - recargo;
    const estadoDelCobro = datos.cobroDelDia ?? "pagado";
    if (jornada > 0 && estadoDelCobro !== "ninguno") {
      cobro({
        clienteId: estadia.clienteId,
        concepto: origen === "dia_de_prueba" ? "dia_de_prueba" : "dia_suelto",
        referenciaId: estadia.id,
        monto: jornada,
        estado: estadoDelCobro,
        emitidoEn: estadia.creadaEn,
        venceEn: fecha,
        pagadoEn: a(datos.dia - (datos.agendadoAntes ?? 2), "21:40"),
        metodo: variar(datos.dia, ["transferencia", "transferencia", "efectivo"] as const),
      });
    }
    if (recargo > 0 && datos.recargo) {
      // Perdonar deja un cobro en cero y reembolsado: la constancia de que
      // alguien lo decidió, y lo que saca la estadía de la cola.
      const perdonado = datos.recargo === "perdonado";
      cobro({
        clienteId: estadia.clienteId,
        concepto: "recargo_jardin",
        referenciaId: estadia.id,
        monto: perdonado ? 0 : recargo,
        estado: perdonado ? "reembolsado" : "pagado",
        emitidoEn: a(datos.dia + 1, "10:30"),
        venceEn: d(datos.dia + 6),
        pagadoEn: perdonado ? undefined : a(datos.dia + 2, "12:10"),
        metodo: perdonado ? undefined : "transferencia",
      });
    }
    return estadia;
  };

  /* ── Hotel ──────────────────────────────────────────────────────── */

  const reservasHotel: ReservaHotel[] = [];

  const hotel = (datos: {
    perro: Perro;
    desde: [number, Hora];
    hasta: [number, Hora];
    llego?: Hora;
    salio?: [number, Hora];
    paseos?: number;
    paseosCortos?: number;
    estado: EstadoReserva;
    indicePerro?: number;
    abono: "pagado" | "pendiente";
    /** El saldo al retiro. `sin_emitir`: queda en la cola de Administración. */
    saldo?: "pagado" | "pendiente" | "sin_emitir";
    reservadoAntes: number;
  }): ReservaHotel => {
    const inicioProgramado = a(...datos.desde);
    const finProgramado = a(...datos.hasta);
    const cotizacion = calcularPrecioHotel({
      inicio: inicioProgramado,
      fin: finProgramado,
      paseosContratados: datos.paseos ?? 0,
      paseosCortosContratados: datos.paseosCortos ?? 0,
      indicePerro: datos.indicePerro ?? 0,
    });
    const creadaEn = a(datos.desde[0] - datos.reservadoAntes, "21:05");
    const inicioReal = datos.llego ? a(datos.desde[0], datos.llego) : undefined;
    const finReal = datos.salio ? a(...datos.salio) : undefined;

    const reserva: ReservaHotel = {
      id: nuevoId("res"),
      clienteId: datos.perro.clienteId,
      perroId: datos.perro.id,
      inicioProgramado,
      finProgramado,
      inicioReal,
      finReal,
      inicioMarcadoEn: inicioReal,
      finMarcadoEn: finReal,
      paseosContratados: datos.paseos ?? 0,
      paseosCortosContratados: datos.paseosCortos ?? 0,
      estado: datos.estado,
      cotizacion,
      abonoPagado: datos.abono === "pagado",
      creadaEn,
    };
    reservasHotel.push(reserva);

    const abono = cotizacion.abono ?? 0;
    cobro({
      clienteId: reserva.clienteId,
      concepto: "abono_hotel",
      referenciaId: reserva.id,
      monto: abono,
      estado: datos.abono,
      emitidoEn: creadaEn,
      venceEn: datos.desde[0] >= 0 ? d(datos.desde[0]) : undefined,
      pagadoEn: a(datos.desde[0] - datos.reservadoAntes + 1, "10:30"),
    });

    if (datos.saldo && datos.saldo !== "sin_emitir" && finReal) {
      const total = calcularPrecioHotel({
        inicio: inicioReal ?? inicioProgramado,
        fin: finReal,
        paseosContratados: datos.paseos ?? 0,
        paseosCortosContratados: datos.paseosCortos ?? 0,
        indicePerro: datos.indicePerro ?? 0,
      }).total;
      cobro({
        clienteId: reserva.clienteId,
        concepto: "saldo_hotel",
        referenciaId: reserva.id,
        monto: total - abono,
        estado: datos.saldo,
        emitidoEn: finReal,
        venceEn: sumarDias(d(datos.salio![0]), 5),
      });
    }
    return reserva;
  };

  /* ── Servicios, tienda, avisos ──────────────────────────────────── */

  const servicios: ServicioAgendado[] = [];

  const servicio = (
    datos: Omit<ServicioAgendado, "id" | "clienteId" | "perroId" | "creadoEn"> & {
      perro: Perro;
      pedidoAntes: number;
      dia: number;
      /** El cobro que emitió Administración al confirmar el valor. */
      cobroEmitido?: { estado: EstadoPago; dia: number };
    },
  ): ServicioAgendado => {
    const { perro: suPerro, pedidoAntes, dia, cobroEmitido, ...resto } = datos;
    const nuevo: ServicioAgendado = {
      id: nuevoId("serv"),
      clienteId: suPerro.clienteId,
      perroId: suPerro.id,
      ...resto,
      creadoEn: a(dia - pedidoAntes, "12:20"),
    };
    servicios.push(nuevo);
    if (cobroEmitido) {
      cobro({
        clienteId: nuevo.clienteId,
        concepto: "servicio",
        referenciaId: nuevo.id,
        monto: nuevo.cotizacion.total,
        estado: cobroEmitido.estado,
        emitidoEn: a(cobroEmitido.dia, "18:10"),
        venceEn: d(cobroEmitido.dia + 10),
      });
    }
    return nuevo;
  };

  const productos: Producto[] = PRODUCTOS.map((p, i) => ({
    id: nuevoId("prod"),
    nombre: p.nombre,
    descripcion: p.descripcion,
    categoria: p.categoria,
    precio: p.precio,
    // Uno agotado y un par con poco, para que el inventario tenga qué avisar.
    stock: i % 8 === 3 ? 0 : i % 5 === 1 ? 2 : 10 + ((i * 7) % 20),
    activo: true,
  }));
  const producto = (nombre: string): Producto =>
    productos.find((p) => p.nombre === nombre)!;

  const ordenes: OrdenTienda[] = [];
  const orden = (datos: {
    clienteId: ID;
    dia: number;
    items: { nombre: string; cantidad: number }[];
    estado: OrdenTienda["estado"];
  }): OrdenTienda => {
    const items = datos.items.map(({ nombre, cantidad }) => {
      const p = producto(nombre);
      return { productoId: p.id, nombre: p.nombre, cantidad, precioUnitario: p.precio };
    });
    const nueva: OrdenTienda = {
      id: nuevoId("orden"),
      clienteId: datos.clienteId,
      items,
      total: items.reduce((s, it) => s + it.precioUnitario * it.cantidad, 0),
      estado: datos.estado,
      creadaEn: a(datos.dia, "20:40"),
    };
    ordenes.push(nueva);
    cobro({
      clienteId: nueva.clienteId,
      concepto: "tienda",
      referenciaId: nueva.id,
      monto: nueva.total,
      estado: datos.estado === "pendiente" ? "pendiente" : "pagado",
      emitidoEn: nueva.creadaEn,
      venceEn: d(datos.dia + 7),
    });
    return nueva;
  };

  const notificaciones: Notificacion[] = [];
  const aviso = (datos: Omit<Notificacion, "id">): void => {
    notificaciones.push({ id: nuevoId("avi"), ...datos });
  };

  const incidentes: Incidente[] = [];
  const incidente = (datos: Omit<Incidente, "id" | "fecha" | "creadoEn"> & {
    dia: number;
    hora: Hora;
  }): void => {
    const { dia, hora, ...resto } = datos;
    incidentes.push({
      id: nuevoId("inc"),
      ...resto,
      fecha: d(dia),
      creadoEn: a(dia, hora),
    });
  };

  /* ══ 1. Camila Rojas: la clienta de siempre ═════════════════════════ */

  const camila = cliente({
    nombre: "Camila",
    apellido: "Rojas",
    telefono: "+569 6123 4501",
    comuna: "Providencia",
    direccion: "Av. Providencia 1840",
    haceDias: 420,
    caso:
      "Pase libre con renovación mensual. Rocco está en la casa hoy (lo marcaron tarde), tiene hotel mañana, un traslado y una vacuna por vencer.",
  });
  const rocco = perro({
    clienteId: camila.id,
    nombre: "Rocco",
    raza: "Mestizo",
    pesoKg: 14,
    sexo: "macho",
    fechaNacimiento: sumarMeses(hoy, -52),
    // Una sola vence pronto: el backoffice la avisa sin que bloquee nada.
    vacunas: [
      ...vacunasQueVencenEn(190).filter((v) => v.tipo !== "octuple"),
      ...vacunasQueVencenEn(12).filter((v) => v.tipo === "octuple"),
    ],
    alimentacion: {
      marca: "Royal Canin",
      unidad: "taza",
      raciones: [
        { cantidad: 0.5, comidas: ["desayuno"] },
        { cantidad: 1, comidas: ["cena"] },
      ],
      notas: "Si no come al almuerzo, no insistir.",
    },
    indicaciones: "Usa arnés, no collar: se suelta.",
    notas: "Regalón, busca upa todo el día.",
    haceDias: 420,
  });

  const suscripcionRocco: Suscripcion = {
    id: nuevoId("susc"),
    clienteId: camila.id,
    perroId: rocco.id,
    tipo: "pase_libre",
    estado: "activa",
    creadaEn: a(-120, "10:00"),
    proximoCobro: sumarDias(ultimoDiaDelMes(hoy), 1),
  };
  suscripciones.push(suscripcionRocco);

  /* ══ 2. Matías Soto: dos perros y el hotel ══════════════════════════ */

  const matias = cliente({
    nombre: "Matías",
    apellido: "Soto",
    telefono: "+569 7234 1188",
    comuna: "Ñuñoa",
    direccion: "Av. Italia 1290",
    haceDias: 310,
    caso:
      "Dos perros: el segundo va con 20% de descuento. Están en el hotel ahora, una estadía anterior dejó saldo por emitir y hay una de ocho noches reservada.",
  });
  const luna = perro({
    clienteId: matias.id,
    nombre: "Luna",
    raza: "Beagle",
    pesoKg: 12.5,
    sexo: "hembra",
    esterilizado: true,
    // Está en el hotel: desayuna y cena acá, y lleva algo mezclado. Es lo
    // que llena el desayuno y la cena de la pantalla de comidas.
    alimentacion: {
      marca: "Proplan",
      unidad: "taza",
      raciones: [{ cantidad: 0.5, comidas: ["desayuno", "cena"] }],
      mezclarCon: "una cucharada de lata",
    },
    haceDias: 310,
  });
  const simon = perro({
    clienteId: matias.id,
    nombre: "Simón",
    raza: "Beagle",
    pesoKg: 13.2,
    sexo: "macho",
    notas: "Juega fuerte con los grandes, ojo con los chiquititos.",
    alimentacion: {
      marca: "Proplan",
      unidad: "taza",
      raciones: [{ cantidad: 1, comidas: ["desayuno", "cena"] }],
    },
    haceDias: 310,
  });

  /* ══ 3. Valentina Muñoz: hotel por confirmar y tienda ═══════════════ */

  const valentina = cliente({
    nombre: "Valentina",
    apellido: "Muñoz",
    telefono: "+569 5543 2290",
    comuna: "Providencia",
    direccion: "Los Leones 455",
    haceDias: 260,
    caso:
      "Hotel por confirmar: falta el abono. Tiene una compra sin pagar. Kira está de cumpleaños; Coco tiene una vacuna y el antiparasitario vencidos.",
  });
  const kira = perro({
    clienteId: valentina.id,
    nombre: "Kira",
    raza: "Beagle",
    pesoKg: 12,
    sexo: "hembra",
    // Cumple hoy: el tablero y la pantalla del equipo lo celebran.
    fechaNacimiento: sumarMeses(hoy, -48),
    haceDias: 260,
  });
  const coco = perro({
    clienteId: valentina.id,
    nombre: "Coco",
    raza: "Cocker Spaniel",
    pesoKg: 13.5,
    sexo: "macho",
    // La antirrábica venció hace diez días y el antiparasitario hace unos quince:
    // los dos se arreglan corrigiendo la ficha, y mientras no se puede agendar.
    vacunas: [
      ...vacunasQueVencenEn(160).filter((v) => v.tipo !== "antirrabica"),
      ...vacunasQueVencenEn(-10).filter((v) => v.tipo === "antirrabica"),
    ],
    ...antiparasitario(45, 1, "NexGard"),
    haceDias: 240,
  });

  /* ══ 4. Josefa Pérez: días sueltos, cancelaciones y devoluciones ════ */

  const josefa = cliente({
    nombre: "Josefa",
    apellido: "Pérez",
    telefono: "+569 8812 0034",
    comuna: "Providencia",
    direccion: "Manuel Montt 980",
    haceDias: 190,
    caso:
      "Días sueltos hoy, mañana y en tres días, para probar cancelar con y sin aviso. Ayer la retiraron tarde, hay una devolución por transferir y un baño por confirmar.",
    // Los dejó la vez que canceló: la próxima devolución no se los vuelve a pedir.
    datosBancarios: {
      titular: "Josefa Pérez Lagos",
      rut: "12.345.678-5",
      banco: "BancoEstado",
      tipoDeCuenta: "Cuenta RUT",
      numero: "12345678",
    },
  });
  const maia = perro({
    clienteId: josefa.id,
    nombre: "Maia",
    raza: "Poodle",
    pesoKg: 6.5,
    sexo: "hembra",
    alimentacion: {
      marca: "Hill's",
      unidad: "g",
      raciones: [{ cantidad: 120, comidas: ["almuerzo"] }],
    },
    alergias: { tiene: true, detalle: "Al pollo. Nada de snacks con pollo." },
    haceDias: 190,
  });

  /* ══ 5. Benjamín Díaz: plan por confirmar y lo que se debe ══════════ */

  const benjamin = cliente({
    nombre: "Benjamín",
    apellido: "Díaz",
    telefono: "+569 9921 7765",
    comuna: "Ñuñoa",
    direccion: "Seminario 655",
    haceDias: 230,
    caso:
      "Compró un plan que espera su pago. Tobi entró ayer sin reserva (falta cobrarlo) y debe un pack de paseos. Ramón es macho sin castrar: no puede agendar hasta que lo castren.",
  });
  const tobi = perro({
    clienteId: benjamin.id,
    nombre: "Tobi",
    raza: "Schnauzer",
    pesoKg: 8,
    sexo: "macho",
    // Sin registro de desparasitación: avisa, pero no bloquea.
    antiparasitario: undefined,
    desparasitadoHasta: undefined,
    haceDias: 230,
  });
  const ramon = perro({
    clienteId: benjamin.id,
    nombre: "Ramón",
    raza: "Jack Russell Terrier",
    pesoKg: 6.8,
    sexo: "macho",
    // Se inscribió de cachorro y pasó su día de prueba cuando a los de
    // menos de 7 meses todavía no se les exigía. Desde el 25-12-2026 no
    // hay excepción por edad: hoy no se podría inscribir así, y no puede
    // agendar hasta castrarlo. Por eso no tiene días de jardín: el test
    // revisa que nadie haya venido saltándose la admisión de hoy.
    esterilizado: false,
    fechaNacimiento: sumarMeses(hoy, -8),
    diaDePrueba: {
      estado: "aprobado",
      fecha: d(-80),
      nota: "Cachorro muy juguetón, se adaptó al tiro.",
    },
    haceDias: 90,
  });

  /* ══ 6. Vicente Contreras: días de prueba que esperan veredicto ════ */

  const vicente = cliente({
    nombre: "Vicente",
    apellido: "Contreras",
    telefono: "+569 6650 3321",
    comuna: "Providencia",
    direccion: "Holanda 1150",
    haceDias: 10,
    caso:
      "Bruno vino ayer a su día de prueba y falta el veredicto. A Nala nadie le marcó la llegada: para probar \"No llegó\".",
  });
  const bruno = perro({
    clienteId: vicente.id,
    nombre: "Bruno",
    raza: "Bulldog Francés",
    pesoKg: 11.5,
    sexo: "macho",
    fechaNacimiento: sumarMeses(hoy, -26),
    diaDePrueba: { estado: "agendado", fecha: d(-1) },
    haceDias: 10,
  });
  const nala = perro({
    clienteId: vicente.id,
    nombre: "Nala",
    raza: "Bulldog Francés",
    pesoKg: 10.8,
    sexo: "hembra",
    fechaNacimiento: sumarMeses(hoy, -26),
    diaDePrueba: { estado: "agendado", fecha: d(-3) },
    haceDias: 10,
  });

  /* ══ 7. Antonia Silva: días de prueba que vienen ════════════════════ */

  const antonia = cliente({
    nombre: "Antonia",
    apellido: "Silva",
    telefono: "+569 7781 4410",
    comuna: "La Reina",
    direccion: "Bilbao 2780",
    haceDias: 6,
    caso:
      "Frida viene mañana a su día de prueba y ya pagó (cancelar ahora cuesta $5.000). Pancho viene en cinco días, sin pagar (se cancela gratis).",
  });
  const frida = perro({
    clienteId: antonia.id,
    nombre: "Frida",
    raza: "Fox Terrier",
    pesoKg: 7.2,
    sexo: "hembra",
    fechaNacimiento: sumarMeses(hoy, -18),
    diaDePrueba: { estado: "agendado", fecha: d(1) },
    haceDias: 6,
  });
  const pancho = perro({
    clienteId: antonia.id,
    nombre: "Pancho",
    raza: "Mestizo",
    pesoKg: 15,
    sexo: "macho",
    fechaNacimiento: sumarMeses(hoy, -30),
    diaDePrueba: { estado: "agendado", fecha: d(5) },
    haceDias: 5,
  });

  /* ══ 8. Martín Fuentes: el día de prueba de hoy y uno recién aprobado ═ */

  const martin = cliente({
    nombre: "Martín",
    apellido: "Fuentes",
    telefono: "+569 5590 1276",
    comuna: "Ñuñoa",
    direccion: "Salvador 1530",
    haceDias: 12,
    caso:
      "Chispa está en la casa en su día de prueba. Lola lo aprobó hace unos días y todavía no reserva: su cuenta le dice que ya puede.",
  });
  const chispa = perro({
    clienteId: martin.id,
    nombre: "Chispa",
    raza: "Westie",
    pesoKg: 8.4,
    sexo: "hembra",
    fechaNacimiento: sumarMeses(hoy, -14),
    diaDePrueba: { estado: "agendado", fecha: d(0) },
    // Recién inscrita y sin la comida anotada: en la pantalla de comidas
    // sale en "Pregúntale a su dueño".
    alimentacion: undefined,
    haceDias: 9,
  });
  const lola = perro({
    clienteId: martin.id,
    nombre: "Lola",
    raza: "Shih Tzu",
    pesoKg: 6,
    sexo: "hembra",
    diaDePrueba: {
      estado: "aprobado",
      fecha: d(-4),
      nota: "Le costó la primera hora, después jugó con todos.",
    },
    haceDias: 12,
  });

  /* ══ 9. Florencia Araya: lo que se conversa ═════════════════════════ */

  const florencia = cliente({
    nombre: "Florencia",
    apellido: "Araya",
    telefono: "+569 8834 5512",
    comuna: "Macul",
    direccion: "Av. Macul 2410",
    haceDias: 40,
    caso:
      "Zeus subió a 24 kg en su ficha: pasa del peso y no puede agendar, sin excepción. El día de prueba de Mila no se aprobó.",
  });
  const mila = perro({
    clienteId: florencia.id,
    nombre: "Mila",
    raza: "Border Collie",
    pesoKg: 17,
    sexo: "hembra",
    sociable: false,
    diaDePrueba: {
      estado: "rechazado",
      fecha: d(-14),
      nota: "Se puso brusca con los más chicos y no se calmó en toda la tarde.",
    },
    haceDias: 40,
  });
  const zeus = perro({
    clienteId: florencia.id,
    nombre: "Zeus",
    raza: "Border Collie",
    // Se inscribió con 19 kg y su dueña corrigió el peso ayer (ver el aviso
    // más abajo). Con 24 kg no se habría podido inscribir: el alta lo
    // rechaza, y desde el 25-12-2026 nadie lo puede habilitar.
    pesoKg: 24,
    sexo: "macho",
    // Tres años y unos meses: con años justos cumpliría hoy, y el
    // cumpleaños de la demo es el de Kira.
    fechaNacimiento: sumarMeses(hoy, -39),
    diaDePrueba: { estado: "pendiente" },
    haceDias: 1,
  });

  /* ══ 10. Isidora Tapia: la que ya era clienta ═══════════════════════ */

  const isidora = cliente({
    nombre: "Isidora",
    apellido: "Tapia",
    telefono: "+569 9012 3387",
    comuna: "Vitacura",
    direccion: "Av. Vitacura 5230",
    haceDias: 2,
    caso:
      "Viene hace años y recién se inscribió: Pituca quedó aprobada sin día de prueba y todavía no reserva nada.",
  });
  perro({
    clienteId: isidora.id,
    nombre: "Pituca",
    raza: "Maltés",
    pesoKg: 4.5,
    sexo: "hembra",
    diaDePrueba: { estado: "aprobado", yaEraCliente: true },
    haceDias: 2,
  });

  /* ── Planes de los que tienen ───────────────────────────────────── */

  const mesPasado = primerDiaDelMes(sumarDias(primerDiaDelMes(hoy), -1));
  const esPrimeroDelMes = hoy === primerDiaDelMes(hoy);

  // Rocco renueva su pase libre el día 1: el de este mes y el anterior.
  plan({
    perro: rocco,
    tipo: "pase_libre",
    compradoEn: instanteEnHora(mesPasado, "07:00"),
    suscripcionId: suscripcionRocco.id,
  });
  plan({
    perro: rocco,
    tipo: "pase_libre",
    compradoEn: instanteEnHora(primerDiaDelMes(hoy), "07:00"),
    suscripcionId: suscripcionRocco.id,
  });

  // Luna compró ocho días este mes. Simón viene sin plan.
  plan({
    perro: luna,
    tipo: "dias",
    dias: 8,
    compradoEn: instanteEnHora(primerDiaDelMes(hoy), "07:30"),
  });

  // El de Tobi espera el pago: se compró ayer, o hoy temprano si hoy es 1.
  // Comprado el día anterior a un día 1 sería un plan del mes pasado, ya
  // vencido, y el caso dejaría de existir.
  plan({
    perro: tobi,
    tipo: "dias",
    dias: 8,
    compradoEn: esPrimeroDelMes ? a(0, "07:30") : a(-1, "21:15"),
    porConfirmar: true,
  });

  /* ── Hotel ──────────────────────────────────────────────────────── */

  // Matías: los dos están adentro ahora. Simón es el segundo perro.
  hotel({
    perro: luna,
    desde: [-2, "10:00"],
    hasta: [2, "12:00"],
    llego: "10:10",
    estado: "en_curso",
    abono: "pagado",
    reservadoAntes: 9,
  });
  hotel({
    perro: simon,
    desde: [-2, "10:00"],
    hasta: [2, "12:00"],
    llego: "10:10",
    estado: "en_curso",
    indicePerro: 1,
    abono: "pagado",
    reservadoAntes: 9,
  });
  // Luna sola, hace diez días: la buscaron tres horas y media tarde y nadie
  // emitió el saldo todavía. Está en "Saldos por emitir".
  hotel({
    perro: luna,
    desde: [-12, "18:00"],
    hasta: [-9, "18:00"],
    llego: "18:05",
    salio: [-9, "21:30"],
    estado: "finalizada",
    abono: "pagado",
    saldo: "sin_emitir",
    reservadoAntes: 6,
  });
  // Ocho noches que vienen, con el 10% por duración y el 20% de Simón.
  hotel({
    perro: luna,
    desde: [10, "10:00"],
    hasta: [18, "10:00"],
    paseos: 3,
    estado: "confirmada",
    abono: "pagado",
    reservadoAntes: 16,
  });
  hotel({
    perro: simon,
    desde: [10, "10:00"],
    hasta: [18, "10:00"],
    estado: "confirmada",
    indicePerro: 1,
    abono: "pagado",
    reservadoAntes: 16,
  });

  // Valentina: la reserva espera el abono. Tres paseos de media hora entran
  // con la promo del folleto y el de quince va suelto.
  hotel({
    perro: kira,
    desde: [4, "11:00"],
    hasta: [7, "11:00"],
    paseos: 3,
    paseosCortos: 1,
    estado: "pendiente",
    abono: "pendiente",
    reservadoAntes: 1,
  });
  // Una estadía anterior, cerrada y pagada entera.
  hotel({
    perro: kira,
    desde: [-20, "10:00"],
    hasta: [-17, "12:00"],
    llego: "10:20",
    salio: [-17, "11:40"],
    estado: "finalizada",
    abono: "pagado",
    saldo: "pagado",
    reservadoAntes: 8,
  });

  // Camila: Rocco se queda dos noches desde mañana. Cancelar ahora ya no
  // devuelve el abono (faltan menos de 48 horas).
  hotel({
    perro: rocco,
    desde: [1, "09:00"],
    hasta: [3, "08:30"],
    estado: "confirmada",
    abono: "pagado",
    reservadoAntes: 8,
  });

  /* ── Jardín: el último mes de los clientes de siempre ───────────── */

  /** Si el perro está en el hotel ese día. */
  const enHotel = (perroId: ID, n: number): boolean =>
    reservasHotel.some(
      (r) =>
        r.perroId === perroId &&
        r.estado !== "cancelada" &&
        a(n, "08:00") < r.finProgramado &&
        a(n, "18:00") > r.inicioProgramado,
    );

  const diaDeRoccoPerdonado = habilHasta(-14);

  for (let n = -DIAS_DE_HISTORIA_DE_LOS_CASOS; n <= -1; n++) {
    const dia = diaDeSemana(d(n));
    const habil = dia >= 1 && dia <= 5;

    // Rocco viene todos los días hábiles con su pase libre.
    if (habil && !enHotel(rocco.id, n)) {
      const tarde = n === diaDeRoccoPerdonado;
      diaDeJardin({
        perro: rocco,
        dia: n,
        desde: "08:00",
        hasta: "17:30",
        llego: variar(n, ["07:50", "08:05", "08:00", "08:10"] as const),
        // Una vez lo buscaron tarde, y se perdonó: con plan el retiro
        // tarde corre desde las 19:00, y el recargo quedó como cobro en
        // cero, que es la constancia de que alguien lo decidió.
        salio: tarde ? "19:40" : variar(n, ["17:20", "17:35", "17:30"] as const),
        recargo: tarde ? "perdonado" : undefined,
        quienMarco: variar(n, STAFF),
        estado: "finalizada",
        agendadoAntes: 1,
      });
    }

    // Maia, martes y jueves, por día.
    if ((dia === 2 || dia === 4) && n !== -1) {
      diaDeJardin({
        perro: maia,
        dia: n,
        desde: "09:00",
        hasta: "16:30",
        llego: "09:05",
        salio: "16:25",
        quienMarco: variar(n + 1, STAFF),
        estado: "finalizada",
        agendadoAntes: 3,
      });
    }

    // Kira lunes y miércoles; Coco la acompaña los miércoles mientras tuvo
    // todo al día. Como segundo perro, a Coco le toca el 20%.
    if ((dia === 1 || dia === 3) && !enHotel(kira.id, n)) {
      diaDeJardin({
        perro: kira,
        dia: n,
        desde: "08:30",
        hasta: "13:30",
        llego: "08:35",
        salio: "13:20",
        quienMarco: variar(n, STAFF),
        estado: "finalizada",
      });
      // Hasta tres semanas atrás: el antiparasitario de un mes se dio hace
      // 45 días, y "un mes" desde febrero son 28. Con margen, nunca vino
      // con algo vencido.
      if (dia === 3 && n <= -21) {
        diaDeJardin({
          perro: coco,
          dia: n,
          desde: "08:30",
          hasta: "13:30",
          llego: "08:35",
          salio: "13:20",
          quienMarco: variar(n, STAFF),
          estado: "finalizada",
        });
      }
    }

    // Luna y Simón, los viernes, cuando no están en el hotel. Luna usa su
    // plan si le corresponde ese mes; Simón paga el día con el 20%.
    if (dia === 5 && !enHotel(luna.id, n) && !enHotel(simon.id, n)) {
      for (const suyo of [luna, simon]) {
        diaDeJardin({
          perro: suyo,
          dia: n,
          desde: "08:00",
          hasta: "18:00",
          llego: "08:20",
          salio: "17:50",
          quienMarco: variar(n, STAFF),
          estado: "finalizada",
        });
      }
    }

    // Tobi, lunes y jueves.
    if ((dia === 1 || dia === 4) && n !== -1) {
      diaDeJardin({
        perro: tobi,
        dia: n,
        desde: "08:30",
        hasta: "17:00",
        llego: "08:40",
        salio: "16:55",
        quienMarco: variar(n + 2, STAFF),
        estado: "finalizada",
        sinPlan: true,
      });
    }
  }

  /* ── Ayer ───────────────────────────────────────────────────────── */

  // Maia salió a las 21:20. Vino con un día suelto, que alcanza hasta el
  // fin de la atención: pasadas las 21:00 es el cargo fijo, y está en la
  // cola de Administración, que decide si lo cobra o lo perdona.
  diaDeJardin({
    perro: maia,
    dia: -1,
    desde: "09:00",
    hasta: "18:30",
    llego: "09:10",
    salio: "21:20",
    quienMarco: "Jorge",
    estado: "finalizada",
    agendadoAntes: 4,
  });

  // Tobi llegó sin reserva. Su plan todavía no está pagado, así que el día
  // va aparte, y nadie lo ha cobrado: está en "Días sin cobrar".
  diaDeJardin({
    perro: tobi,
    dia: -1,
    desde: "10:20",
    hasta: "17:00",
    llego: "10:20",
    salio: "17:10",
    quienMarco: "Nico",
    estado: "finalizada",
    cobroDelDia: "ninguno",
    agendadoAntes: 0,
  });

  /* ── Hoy y lo que viene en el jardín ────────────────────────────── */

  // Rocco llegó 07:45 y lo marcaron 08:30: la diferencia se ve en la ficha.
  diaDeJardin({
    perro: rocco,
    dia: 0,
    desde: "08:00",
    hasta: "17:30",
    llego: "07:45",
    marcoLlegada: "08:30",
    quienMarco: "Cata",
    estado: "presente",
    agendadoAntes: 1,
  });

  // Maia: hoy (por llegar), mañana temprano y en tres días, todos pagados.
  // Cancelar el de mañana ya no devuelve nada; el de en tres días sí, y
  // como ya pagó, aparece en "Por devolver" con la cuenta que dejó.
  diaDeJardin({
    perro: maia,
    dia: 0,
    desde: "10:00",
    hasta: "17:00",
    estado: "esperada",
  });
  diaDeJardin({
    perro: maia,
    dia: 1,
    desde: "08:00",
    hasta: "17:00",
    estado: "esperada",
    agendadoAntes: 5,
  });
  diaDeJardin({
    perro: maia,
    dia: 3,
    desde: "09:00",
    hasta: "18:00",
    estado: "esperada",
    agendadoAntes: 6,
  });

  // Tobi, en tres días y sin pagar: cancelarlo a tiempo lo anula y no hay
  // nada que devolver.
  diaDeJardin({
    perro: tobi,
    dia: 3,
    desde: "08:30",
    hasta: "17:30",
    estado: "esperada",
    cobroDelDia: "pendiente",
    agendadoAntes: 1,
  });

  // El día que Josefa canceló a tiempo, después de pagarlo: el cobro quedó
  // reembolsado con su monto, y la plata sigue esperando la transferencia.
  const diaCancelado = diaDeJardin({
    perro: maia,
    dia: 8,
    desde: "08:30",
    hasta: "18:00",
    estado: "cancelada",
    agendadoAntes: 12,
  });
  const cobroCancelado = pagos.find((p) => p.referenciaId === diaCancelado.id)!;
  cobroCancelado.estado = "reembolsado";
  const canceloEn = a(-1, "21:10");
  aviso({
    clienteId: josefa.id,
    perroId: maia.id,
    titulo: `${josefa.nombre} ${josefa.apellido} canceló el día de ${maia.nombre}`,
    cambios: [
      { campo: "Día", despues: formatearFechaCorta(diaCancelado.fecha) },
      {
        campo: "Aviso",
        despues: describirAviso(
          (Date.parse(diaCancelado.inicioProgramado) - Date.parse(canceloEn)) /
            3_600_000,
        ),
      },
      {
        campo: "Cobro",
        despues: `hay que devolverle ${formatearCLP(cobroCancelado.monto)}`,
      },
    ],
    leida: false,
    creadaEn: canceloEn,
  });

  /* ── Días de prueba ─────────────────────────────────────────────── */

  const diaDePrueba = (datos: {
    perro: Perro;
    dia: number;
    desde: Hora;
    llego?: Hora;
    salio?: Hora;
    estado: EstadoEstadia;
    pagado: boolean;
    agendadoAntes: number;
  }): EstadiaJardin => {
    const [h, m] = datos.desde.split(":").map(Number);
    const hasta = `${String(h + NEGOCIO.diaDePrueba.horasDeEstadia).padStart(2, "0")}:${String(m).padStart(2, "0")}` as Hora;
    return diaDeJardin({
      perro: datos.perro,
      dia: datos.dia,
      desde: datos.desde,
      hasta,
      llego: datos.llego,
      salio: datos.salio,
      quienMarco: "Cata",
      estado: datos.estado,
      origen: "dia_de_prueba",
      cobroDelDia: datos.pagado ? "pagado" : "pendiente",
      agendadoAntes: datos.agendadoAntes,
    });
  };

  // Ya pasaron y esperan veredicto: Bruno vino; a Nala nadie le marcó nada.
  diaDePrueba({ perro: bruno, dia: -1, desde: "09:00", llego: "09:05", salio: "15:10", estado: "finalizada", pagado: true, agendadoAntes: 8 });
  diaDePrueba({ perro: nala, dia: -3, desde: "10:00", estado: "esperada", pagado: true, agendadoAntes: 6 });

  // Hoy: Chispa está en la casa.
  diaDePrueba({ perro: chispa, dia: 0, desde: "08:30", llego: "08:35", estado: "presente", pagado: true, agendadoAntes: 7 });

  // Los que vienen: Frida mañana (pagado), Pancho en cinco días (sin pagar).
  diaDePrueba({ perro: frida, dia: 1, desde: "09:00", estado: "esperada", pagado: true, agendadoAntes: 5 });
  diaDePrueba({ perro: pancho, dia: 5, desde: "09:00", estado: "esperada", pagado: false, agendadoAntes: 4 });

  // Los que ya tienen veredicto.
  diaDePrueba({ perro: lola, dia: -4, desde: "09:30", llego: "09:30", salio: "15:35", estado: "finalizada", pagado: true, agendadoAntes: 6 });
  diaDePrueba({ perro: mila, dia: -14, desde: "09:00", llego: "09:10", salio: "15:00", estado: "finalizada", pagado: true, agendadoAntes: 20 });
  diaDePrueba({ perro: ramon, dia: -80, desde: "09:00", llego: "09:00", salio: "15:00", estado: "finalizada", pagado: true, agendadoAntes: 5 });

  /* ── Servicios ──────────────────────────────────────────────────── */

  // El baño que Josefa pidió desde el portal: espera que la casa le ponga
  // precio. Sin cobro hasta entonces.
  servicio({
    perro: maia,
    tipo: "spa",
    nivelSpa: "peloLargo",
    fechaHora: a(5, "11:00"),
    estado: "por_confirmar",
    cotizacion: cotizarSpa({ pesoKg: maia.pesoKg, nivel: "peloLargo" }),
    dia: 5,
    pedidoAntes: 6,
  });

  // El traslado que lleva a Rocco a la casa al salir del hotel. La casa ya
  // confirmó el valor y emitió el cobro.
  servicio({
    perro: rocco,
    tipo: "traslado",
    km: 4.2,
    fechaHora: a(3, "08:30"),
    estado: "agendado",
    cotizacion: cotizarTraslado({ km: 4.2, fechaHora: a(3, "08:30") }),
    dia: 3,
    pedidoAntes: 6,
    cobroEmitido: { estado: "pendiente", dia: -2 },
  });

  // El pack de tres paseos de Tobi: se hizo y el cobro sigue pendiente.
  servicio({
    perro: tobi,
    tipo: "paseo",
    duracionMin: 30,
    cantidad: 3,
    fechaHora: a(-5, "16:00"),
    estado: "realizado",
    cotizacion: cotizarPaseo({ duracionMin: 30, cantidad: 3 }),
    dia: -5,
    pedidoAntes: 3,
    cobroEmitido: { estado: "pendiente", dia: -5 },
  });

  // El baño de Kira durante su estadía anterior, pagado.
  servicio({
    perro: kira,
    tipo: "spa",
    nivelSpa: "peloCorto",
    fechaHora: a(-18, "15:00"),
    estado: "realizado",
    cotizacion: cotizarSpa({ pesoKg: kira.pesoKg, nivel: "peloCorto" }),
    dia: -18,
    pedidoAntes: 4,
    cobroEmitido: { estado: "pagado", dia: -18 },
  });

  /* ── Tienda ─────────────────────────────────────────────────────── */

  orden({
    clienteId: camila.id,
    dia: -10,
    items: [{ nombre: "Snack dental x 7", cantidad: 2 }],
    estado: "entregada",
  });
  orden({
    clienteId: matias.id,
    dia: -3,
    items: [{ nombre: "Collar de cuero con placa", cantidad: 1 }],
    estado: "pagada",
  });
  orden({
    clienteId: valentina.id,
    dia: -1,
    items: [
      { nombre: "Kong rellenable mediano", cantidad: 1 },
      { nombre: "Galletas de manzana artesanales", cantidad: 2 },
    ],
    estado: "pendiente",
  });

  /* ── Avisos para Administración ─────────────────────────────────── */

  aviso({
    clienteId: florencia.id,
    perroId: zeus.id,
    titulo: `${florencia.nombre} ${florencia.apellido} cambió la ficha de ${zeus.nombre}`,
    cambios: [
      {
        campo: "Peso",
        antes: "19 kg",
        despues: `${zeus.pesoKg} kg`,
      },
    ],
    leida: false,
    creadaEn: zeus.creadoEn,
  });
  aviso({
    clienteId: valentina.id,
    perroId: kira.id,
    titulo: `${valentina.nombre} ${valentina.apellido} cambió la ficha de ${kira.nombre}`,
    cambios: [{ campo: "Peso", antes: "11 kg", despues: `${kira.pesoKg} kg` }],
    leida: true,
    creadaEn: a(-2, "18:05"),
  });

  /* ── Incidentes ─────────────────────────────────────────────────── */

  incidente({
    perroId: rocco.id,
    dia: habilHasta(-10),
    hora: "12:40",
    tipo: "comportamiento",
    gravedad: "leve",
    descripcion: "Gruñó cuando otro perro se acercó a su plato.",
    autorStaff: "Nico",
  });
  incidente({
    perroId: rocco.id,
    dia: habilHasta(-21),
    hora: "16:15",
    tipo: "salud",
    gravedad: "moderado",
    descripcion: "Se le notó una cojera leve en la pata trasera. Avisamos al dueño.",
    autorStaff: "Pili",
  });
  incidente({
    perroId: mila.id,
    dia: -14,
    hora: "14:20",
    tipo: "pelea",
    gravedad: "moderado",
    descripcion: "Se trenzó con otro perro por un juguete; los separamos al tiro, sin heridas.",
    autorStaff: "Cata",
  });

  /* ── Reportes y la bandeja de WhatsApp ──────────────────────────── */

  const reportes: Reporte[] = [];
  for (let n = -DIAS_DE_HISTORIA_DE_LOS_CASOS; n <= -1; n++) {
    const presentes = estadiasJardin
      .filter((e) => e.fecha === d(n) && e.estado === "finalizada")
      .map((e) => e.perroId);
    if (presentes.length === 0) continue;
    reportes.push({
      id: nuevoId("rep"),
      perroIds: presentes.slice(0, 4),
      fecha: d(n),
      nota: variar(n, NOTAS_REPORTE),
      autorStaff: variar(n, STAFF),
      creadoEn: a(n, "13:30"),
    });
  }

  const mensajes: MensajeSaliente[] = [];
  for (const reporte of reportes) {
    const { mensajes: borradores } = armarMensajesDeReporte({
      reporte,
      perros,
      clientes,
      ahora: reporte.creadoEn,
    });
    for (const borrador of borradores) {
      // El de ayer a Josefa no salió: queda en la bandeja para reintentarlo.
      const fallido = reporte.fecha === d(-1) && borrador.clienteId === josefa.id;
      const numero = mensajes.length;
      mensajes.push({
        ...borrador,
        id: nuevoId("msg"),
        estado: fallido ? "fallido" : numero % 5 === 4 ? "entregado" : "leido",
        intentos: 1,
        idProveedor: fallido
          ? undefined
          : `wamid.SIM${String(numero).padStart(6, "0")}`,
        error: fallido
          ? "El número no tiene WhatsApp o bloqueó los mensajes del negocio."
          : undefined,
      });
    }
  }

  /* ── La planilla de turnos: tres días atrás y tres adelante ─────── */

  // Acá sí hay turnos, al revés que en la historia sorteada: la planilla y
  // el botón de fichar son casos a probar, y el botón aparece solo si quien
  // entra tiene turno hoy.
  const turnos: Turno[] = [];
  const enLaCasa = (metros: number) => ({
    lat: NEGOCIO.ubicacion.lat + metros / 111_000,
    lng: NEGOCIO.ubicacion.lng,
    precisionM: 20,
  });
  for (let n = -3; n <= 3; n++) {
    const finde = esFinDeSemana(d(n));
    const par = n % 2 === 0;
    const bloques: { quien: string; desde: string; hasta: string }[] = finde
      ? [
          { quien: idDeStaff("Pili"), desde: "08:30", hasta: "15:00" },
          { quien: ADMIN_DEL_PROTOTIPO.id, desde: "14:30", hasta: "21:00" },
        ]
      : [
          { quien: idDeStaff(par ? "Cata" : "Nico"), desde: "07:00", hasta: "14:00" },
          { quien: idDeStaff(par ? "Jorge" : "Pili"), desde: "13:30", hasta: "21:00" },
        ];

    // En dos días, nadie cubre la tarde: la planilla lo marca como hueco.
    if (n === 2) bloques.pop();

    bloques.forEach((bloque, i) => {
      const turno: Turno = {
        id: nuevoId("turno"),
        perfilId: bloque.quien,
        fecha: d(n),
        desde: bloque.desde,
        hasta: bloque.hasta,
        creadoEn: a(-7, "18:00"),
      };
      // Lo que ya pasó se fichó, con sus tropiezos: una entrada tarde, una
      // salida sin permiso de ubicación y una entrada lejos de la casa.
      if (n < 0) {
        const tarde = n === -1 && i === 0;
        turno.entradaReal = a(n, (tarde ? sumarMinutos(bloque.desde, 25) : sumarMinutos(bloque.desde, -4)));
        turno.salidaReal = a(n, sumarMinutos(bloque.hasta, 6));
        turno.entradaUbicacion =
          n === -3 && i === 0 ? enLaCasa(3_000) : enLaCasa(30);
        turno.salidaUbicacion =
          n === -2 && i === 1 ? { sinUbicacion: "permiso" } : enLaCasa(25);
      }
      turnos.push(turno);
    });
  }

  /* ── Las tareas diarias: las sugeridas, ya cargadas ─────────────── */

  // En producción la lista parte vacía y la arma la casa. Acá no: la
  // pestaña Tareas del cuidador y la tarjeta de Hoy son pantallas a probar,
  // y con la lista vacía la primera se ve en blanco y la segunda ni
  // aparece. Son las mismas que carga el botón de /admin/tareas, así que
  // tocarlo en la demo dice que ya estaban.
  //
  // Sin nada marcado: qué está hecho depende de la hora en que se abra, y
  // un desayuno marcado a las siete de la mañana sería un dato inventado.
  // Parten hace dos semanas para que la de cada dos semanas ya tenga
  // historia y el editor pueda decir cuándo toca de nuevo.
  const tareasDiarias: TareaDiaria[] = NEGOCIO.tareasDiarias.sugeridas.map(
    (sugerida, i) => ({
      id: nuevoId("tarea"),
      titulo: sugerida.titulo,
      instrucciones:
        "instrucciones" in sugerida ? sugerida.instrucciones : undefined,
      diasDeLaSemana: [...sugerida.diasDeLaSemana],
      horasRecomendadas: [...sugerida.horasRecomendadas],
      cadaSemanas: sugerida.cadaSemanas,
      desde: d(-14),
      activa: true,
      orden: i + 1,
      creadaEn: a(-14, "18:00"),
    }),
  );

  return {
    hoy,
    escenario: "casos",
    casos,
    clientes,
    perros,
    turnos,
    tareasDiarias,
    registrosDeTareasDiarias: [],
    // Sin nada marcado, igual que las tareas: qué comió cada uno depende de
    // la hora en que se abra la demo.
    registrosDeComidas: [],
    reservasHotel,
    estadiasJardin,
    planes,
    suscripciones,
    servicios,
    pagos,
    cuentasMensuales: [],
    productos,
    ordenes,
    reportes,
    incidentes,
    mensajes,
    notificaciones,
    configuracion: configuracionPorDefecto(a(0, "07:00")),
  };
}

/** "07:00" + 25 → "07:25". */
function sumarMinutos(hora: string, minutos: number): string {
  const [h, m] = hora.split(":").map(Number);
  const total = h * 60 + m + minutos;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
