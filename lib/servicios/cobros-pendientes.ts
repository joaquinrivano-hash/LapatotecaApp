/**
 * Lo que quedó calculado esperando que alguien decida.
 *
 * El cuidador registra la salida y nada más: ni emite cobros ni perdona
 * atrasos. De ahí salen dos colas que mira Administración, y son distintas
 * entre sí:
 *
 *   · El **recargo fuera de horario** es una DECISIÓN. El pack cubre el día,
 *     no que lo pasen a buscar a las ocho y media; pero si el dueño se quedó
 *     pegado en el Costanera una vez, la dueña puede perdonarlo. Nadie que
 *     esté entregando un perro en la puerta debería tener que tomar esa
 *     decisión con el dueño mirando.
 *
 *   · El **saldo de hotel** no es una decisión, es una EMISIÓN. El hotel se
 *     paga según la salida real y el abono ya cubrió una parte; lo que falta
 *     se debe. Lo único que cambió es quién lo emite.
 *
 * Las dos colas se contestan igual: "¿existe ya un cobro de este concepto
 * para esta estadía?". Si no existe, está pendiente de decidir.
 */

import { armarMensajeDeCobro } from "@/lib/integraciones/mensajeria/armado";
import { despacharArmado } from "@/lib/integraciones/mensajeria/servicio";
import type { CanalMensajeria } from "@/lib/integraciones/tipos";
import {
  abonoCobrado,
  cotizarSalidaHotel,
  saldoHotel,
} from "@/lib/rules/precio-hotel";
import { fechaISO } from "@/lib/utils/fecha";
import {
  calcularRecargoFueraDeHorario,
  totalDelDiaSinRecargo,
} from "@/lib/rules/precio-jardin";
import { calcularRecargoPorLlegada } from "@/lib/rules/recargo-llegada";
import type { RepositorioPatoteca } from "@/lib/repo/tipos";
import type {
  Cliente,
  EstadiaJardin,
  FechaISO,
  ID,
  InstanteISO,
  Pago,
  Perro,
  ReservaHotel,
  ServicioAgendado,
} from "@/lib/types";

export class DecisionImposible extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "DecisionImposible";
  }
}

/* ── Los servicios que pidió el dueño ──────────────────────────────── */

/**
 * Un servicio agendado desde el portal que todavía no tiene precio firme.
 *
 * El dueño vio el afiche y la pantalla le prometió que le hablamos para
 * confirmar el valor: el baño depende del pelo y del peso que se ven acá, y
 * el traslado de los kilómetros y de la hora. Por eso nace sin cobro
 * (`agendarServicio`), y esta es la cola que cierra la promesa.
 *
 * A diferencia de las otras tres, acá el monto NO está decidido. En el
 * recargo la pregunta es si se cobra; en el saldo y en el día, cuándo se
 * emite. Acá la pregunta es cuánto, y la respuesta sale de una conversación
 * que la app no tuvo.
 *
 * Una cola que nadie mira es peor que no prometer nada: sin esto, un
 * servicio pedido desde el portal no se cobra nunca.
 */
export interface ServicioPorConfirmar {
  servicio: ServicioAgendado;
  perro: Perro | null;
  cliente: Cliente | null;
  /** Lo que el dueño vio en el portal, que es por dónde parte la conversación. */
  cotizado: number;
}

export async function serviciosPorConfirmar(
  repo: RepositorioPatoteca,
): Promise<ServicioPorConfirmar[]> {
  const servicios = await repo.servicios.listar();
  const esperando = servicios.filter((s) => s.estado === "por_confirmar");
  if (esperando.length === 0) return [];

  const [perros, clientes] = await Promise.all([
    repo.perros.listar(),
    repo.clientes.listar(),
  ]);

  return esperando
    .map((servicio) => ({
      servicio,
      perro: perros.find((p) => p.id === servicio.perroId) ?? null,
      cliente: clientes.find((c) => c.id === servicio.clienteId) ?? null,
      cotizado: servicio.cotizacion.total,
    }))
    // Lo que lleva más tiempo esperando primero: lo que se añeja es lo que
    // se termina no cobrando, y acá además hay alguien esperando que le
    // hablen.
    .sort((a, b) => a.servicio.creadoEn.localeCompare(b.servicio.creadoEn));
}

/**
 * Le pone precio al servicio y lo cobra.
 *
 * La cotización original NO se toca: es lo que el dueño vio y por eso
 * quedó guardada. Si el valor final es otro, el que manda es el del cobro,
 * igual que en el hotel, donde la cotización es una cosa y el saldo que se
 * emite al retiro es otra. Reescribirla dejaría el desglose sin cuadrar
 * con su propio total y borraría de qué se habló.
 */
export async function confirmarServicio(
  repo: RepositorioPatoteca,
  servicioId: ID,
  monto: number,
  ahora: InstanteISO = new Date().toISOString(),
  canal?: CanalMensajeria,
): Promise<{ servicio: ServicioAgendado; pago: Pago }> {
  const servicio = await repo.servicios.obtener(servicioId);
  if (!servicio) throw new DecisionImposible("Ese servicio ya no está.");
  if (servicio.estado !== "por_confirmar") {
    throw new DecisionImposible("Ese servicio ya tiene su valor confirmado.");
  }
  if (!Number.isFinite(monto) || monto < 0) {
    throw new DecisionImposible("El valor tiene que ser un monto válido.");
  }

  const pago = await repo.pagos.crear({
    clienteId: servicio.clienteId,
    concepto: "servicio",
    referenciaId: servicio.id,
    monto: Math.round(monto),
    estado: "pendiente",
    emitidoEn: ahora,
    venceEn: fechaISO(servicio.fechaHora),
  });

  const confirmado = await repo.servicios.actualizar(servicioId, {
    estado: "agendado",
  });

  // Emitir un cobro es avisarlo, igual que en `cobrarPendiente`: el dueño
  // no estuvo presente cuando se fijó el precio.
  if (canal) {
    await avisarDelCobro(repo, canal, pago, "el servicio que pediste", ahora);
  }

  return { servicio: confirmado, pago };
}

/* ── El recargo del jardín ─────────────────────────────────────────── */

export interface RecargoPorDecidir {
  estadia: EstadiaJardin;
  monto: number;
  /** A qué hora se fue de verdad: es lo que se mira para decidir. */
  retiro: InstanteISO;
}

/** El recargo que le corresponde a una estadía ya cerrada, si lo hubo. */
function recargoDe(estadia: EstadiaJardin): { monto: number } {
  if (!estadia.finReal) return { monto: 0 };
  const inicio = estadia.inicioReal ?? estadia.inicioProgramado;
  const { monto } = calcularRecargoFueraDeHorario(
    inicio,
    estadia.finReal,
    estadia.origen,
  );
  return { monto };
}

/**
 * Un cobro de este concepto para esta estadía significa "ya se decidió",
 * tenga monto o no: perdonar deja un cobro en cero, no deja un vacío.
 */
function yaDecidido(pagos: Pago[], estadiaId: ID): boolean {
  return pagos.some(
    (p) => p.referenciaId === estadiaId && p.concepto === "recargo_jardin",
  );
}

export async function recargosPorDecidir(
  repo: RepositorioPatoteca,
): Promise<RecargoPorDecidir[]> {
  const [estadias, pagos] = await Promise.all([
    repo.estadiasJardin.listar(),
    repo.pagos.listar(),
  ]);

  return estadias
    .filter((e) => e.estado === "finalizada" && !yaDecidido(pagos, e.id))
    .flatMap((estadia) => {
      const { monto } = recargoDe(estadia);
      return monto > 0 && estadia.finReal
        ? [{ estadia, monto, retiro: estadia.finReal }]
        : [];
    })
    .sort((a, b) => a.retiro.localeCompare(b.retiro));
}

async function decidirRecargo(
  repo: RepositorioPatoteca,
  estadiaId: ID,
  monto: number,
  ahora: InstanteISO,
): Promise<Pago> {
  const estadia = await repo.estadiasJardin.obtener(estadiaId);
  if (!estadia) throw new DecisionImposible(`No existe la estadía ${estadiaId}`);

  const pagos = await repo.pagos.listar();
  if (yaDecidido(pagos, estadiaId)) {
    throw new DecisionImposible("Ese retiro tarde ya se decidió.");
  }

  return repo.pagos.crear({
    clienteId: estadia.clienteId,
    concepto: "recargo_jardin",
    referenciaId: estadia.id,
    monto,
    // Un recargo perdonado nace reembolsado en cero, que es como la app ya
    // anula el cobro del día de prueba. Borrarlo sería más limpio de mirar y
    // dejaría la cobranza del mes sin poder explicarse: un cobro que
    // desaparece no deja rastro de que existió ni de que alguien lo perdonó.
    estado: monto > 0 ? "pendiente" : "reembolsado",
    emitidoEn: ahora,
  });
}

/** Lo cobra: nace pendiente y entra en la cuenta del mes como cualquier otro. */
export async function cobrarRecargo(
  repo: RepositorioPatoteca,
  estadiaId: ID,
  ahora: InstanteISO = new Date().toISOString(),
): Promise<Pago> {
  const estadia = await repo.estadiasJardin.obtener(estadiaId);
  if (!estadia) throw new DecisionImposible(`No existe la estadía ${estadiaId}`);

  const { monto } = recargoDe(estadia);
  if (monto <= 0) {
    throw new DecisionImposible("Ese retiro no tiene recargo que cobrar.");
  }
  return decidirRecargo(repo, estadiaId, monto, ahora);
}

/** Lo perdona, dejando constancia de que se perdonó. */
export async function perdonarRecargo(
  repo: RepositorioPatoteca,
  estadiaId: ID,
  ahora: InstanteISO = new Date().toISOString(),
): Promise<Pago> {
  return decidirRecargo(repo, estadiaId, 0, ahora);
}

/* ── La llegada fuera del horario de atención ─────────────────────── */

/**
 * El perro que llegó de noche, con reserva o sin ella, de jardín o de hotel.
 *
 * Es una DECISIÓN, igual que el retiro tarde: se cobra o se perdona, y
 * perdonar deja su cobro en cero. Sale de la hora REAL de llegada, así que
 * se ofrece recién con la visita cerrada: mientras el perro está en la casa
 * la llegada todavía se puede corregir, y un cobro emitido no se corrige
 * solo.
 */
export interface LlegadaPorDecidir {
  linea: "jardin" | "hotel";
  /** La estadía o la reserva. */
  referenciaId: ID;
  clienteId: ID;
  perroId: ID;
  /** El día en que se cerró la visita: con ese se ordena la cola. */
  fecha: FechaISO;
  llegada: InstanteISO;
  /** "22:00 a 23:00". */
  tramo: string;
  monto: number;
}

const CONCEPTO_DE_LLEGADA = {
  jardin: "recargo_llegada_jardin",
  hotel: "recargo_llegada_hotel",
} as const;

function llegadaDecidida(pagos: Pago[], llegada: LlegadaPorDecidir): boolean {
  return pagos.some(
    (p) =>
      p.referenciaId === llegada.referenciaId &&
      p.concepto === CONCEPTO_DE_LLEGADA[llegada.linea],
  );
}

function llegadaDeEstadia(estadia: EstadiaJardin): LlegadaPorDecidir | null {
  if (estadia.estado !== "finalizada" || !estadia.inicioReal) return null;
  const recargo = calcularRecargoPorLlegada(estadia.inicioReal);
  if (!recargo) return null;
  return {
    linea: "jardin",
    referenciaId: estadia.id,
    clienteId: estadia.clienteId,
    perroId: estadia.perroId,
    fecha: estadia.fecha,
    llegada: estadia.inicioReal,
    ...recargo,
  };
}

function llegadaDeReserva(reserva: ReservaHotel): LlegadaPorDecidir | null {
  if (reserva.estado !== "finalizada" || !reserva.inicioReal) return null;
  const recargo = calcularRecargoPorLlegada(reserva.inicioReal);
  if (!recargo) return null;
  return {
    linea: "hotel",
    referenciaId: reserva.id,
    clienteId: reserva.clienteId,
    perroId: reserva.perroId,
    fecha: fechaISO(reserva.finReal ?? reserva.inicioReal),
    llegada: reserva.inicioReal,
    ...recargo,
  };
}

export async function llegadasPorDecidir(
  repo: RepositorioPatoteca,
): Promise<LlegadaPorDecidir[]> {
  const [estadias, reservas, pagos] = await Promise.all([
    repo.estadiasJardin.listar(),
    repo.reservasHotel.listar(),
    repo.pagos.listar(),
  ]);

  return [
    ...estadias.map(llegadaDeEstadia),
    ...reservas.map(llegadaDeReserva),
  ]
    .filter((l): l is LlegadaPorDecidir => l !== null)
    .filter((l) => !llegadaDecidida(pagos, l))
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/** La llegada de una estadía o una reserva, la que sea ese id. */
async function llegadaDe(
  repo: RepositorioPatoteca,
  referenciaId: ID,
): Promise<LlegadaPorDecidir> {
  const estadia = await repo.estadiasJardin.obtener(referenciaId);
  const reserva = estadia ? null : await repo.reservasHotel.obtener(referenciaId);
  if (!estadia && !reserva) {
    throw new DecisionImposible(`No existe la visita ${referenciaId}`);
  }

  const llegada = estadia ? llegadaDeEstadia(estadia) : llegadaDeReserva(reserva!);
  if (!llegada) {
    throw new DecisionImposible(
      "Esa llegada no tiene recargo: fue en horario, o la visita sigue abierta.",
    );
  }
  return llegada;
}

async function decidirLlegada(
  repo: RepositorioPatoteca,
  referenciaId: ID,
  cobrar: boolean,
  ahora: InstanteISO,
): Promise<Pago> {
  const llegada = await llegadaDe(repo, referenciaId);
  if (llegadaDecidida(await repo.pagos.listar(), llegada)) {
    throw new DecisionImposible("Esa llegada fuera de horario ya se decidió.");
  }

  return repo.pagos.crear({
    clienteId: llegada.clienteId,
    concepto: CONCEPTO_DE_LLEGADA[llegada.linea],
    referenciaId,
    monto: cobrar ? llegada.monto : 0,
    // Perdonada nace reembolsada en cero, como el retiro tarde: deja
    // constancia de que hubo algo que decidir y de que alguien lo decidió.
    estado: cobrar ? "pendiente" : "reembolsado",
    emitidoEn: ahora,
  });
}

export async function cobrarLlegada(
  repo: RepositorioPatoteca,
  referenciaId: ID,
  ahora: InstanteISO = new Date().toISOString(),
): Promise<Pago> {
  return decidirLlegada(repo, referenciaId, true, ahora);
}

export async function perdonarLlegada(
  repo: RepositorioPatoteca,
  referenciaId: ID,
  ahora: InstanteISO = new Date().toISOString(),
): Promise<Pago> {
  return decidirLlegada(repo, referenciaId, false, ahora);
}

/* ── El día de jardín que nadie alcanzó a pagar por adelantado ────── */

export interface DiaPorCobrar {
  estadia: EstadiaJardin;
  monto: number;
}

/**
 * Días sueltos sin cobro emitido.
 *
 * En la práctica son los ingresos no planificados: el perro que apareció en
 * la puerta. Un día reservado desde el portal ya trae su cobro desde que se
 * agendó, así que no cae acá — y eso es justo lo que hace que esta cola sea
 * la red de seguridad: si una jornada se registró y nunca se cobró, aparece.
 */
export async function diasPorCobrar(
  repo: RepositorioPatoteca,
  ahora: InstanteISO = new Date().toISOString(),
): Promise<DiaPorCobrar[]> {
  const [estadias, pagos] = await Promise.all([
    repo.estadiasJardin.listar(),
    repo.pagos.listar(),
  ]);
  const hoy = fechaISO(ahora);

  return estadias
    .filter(
      (e) =>
        e.origen === "dia_suelto" &&
        e.estado !== "cancelada" &&
        !enCursoHoy(e, hoy) &&
        !pagos.some(
          (p) => p.referenciaId === e.id && p.concepto === "dia_suelto",
        ),
    )
    .map((estadia) => ({ estadia, monto: montoDelDia(estadia) }))
    .filter((d) => d.monto > 0)
    .sort((a, b) => a.estadia.fecha.localeCompare(b.estadia.fecha));
}

/**
 * El perro sigue en la casa: su día todavía no tiene precio.
 *
 * El tramo sale de las horas que estuvo, y eso se sabe al retiro. Ofrecer
 * cobrarlo antes era emitir la estimación —"menos de 4 h"— de una jornada
 * que podía terminar siendo de nueve, y un cobro emitido ya no se corrige
 * solo. Uno de un día anterior que nadie cerró sí aparece: esa es la red de
 * seguridad, y esconderlo sería perderlo.
 */
function enCursoHoy(estadia: EstadiaJardin, hoy: string): boolean {
  return estadia.estado === "presente" && estadia.fecha === hoy;
}

/**
 * Lo que se emite por el día: el día, **sin el retiro tarde**.
 *
 * El recargo tiene su propia cola y su propia decisión. Con el total entero
 * acá, el perro sin reserva que se iba tarde pagaba el recargo adentro del
 * día —sin que nadie lo decidiera— y otra vez si alguien tocaba "cobrar" en
 * la cola del recargo.
 */
function montoDelDia(estadia: EstadiaJardin): number {
  return estadia.cotizacion ? totalDelDiaSinRecargo(estadia.cotizacion) : 0;
}

export async function emitirDiaDeJardin(
  repo: RepositorioPatoteca,
  estadiaId: ID,
  ahora: InstanteISO = new Date().toISOString(),
): Promise<Pago> {
  const estadia = await repo.estadiasJardin.obtener(estadiaId);
  if (!estadia) throw new DecisionImposible(`No existe la estadía ${estadiaId}`);

  const pagos = await repo.pagos.listar();
  if (
    pagos.some(
      (p) => p.referenciaId === estadiaId && p.concepto === "dia_suelto",
    )
  ) {
    throw new DecisionImposible("Ese día ya está cobrado.");
  }

  if (enCursoHoy(estadia, fechaISO(ahora))) {
    throw new DecisionImposible(
      "Todavía está en la casa: el día se cobra cuando se marque su salida, con las horas de verdad.",
    );
  }

  const monto = montoDelDia(estadia);
  if (monto <= 0) {
    throw new DecisionImposible("Ese día no tiene nada que cobrar.");
  }

  return repo.pagos.crear({
    clienteId: estadia.clienteId,
    concepto: "dia_suelto",
    referenciaId: estadia.id,
    monto,
    estado: "pendiente",
    emitidoEn: ahora,
  });
}

/* ── El saldo del hotel ────────────────────────────────────────────── */

export interface SaldoPorEmitir {
  reserva: ReservaHotel;
  saldo: number;
}

/**
 * Lo que falta por cobrar de una estadía de hotel ya cerrada.
 *
 * El total se vuelve a cotizar con las horas reales —así una hora corregida
 * entra sola— conservando lo acordado al reservar. Y el abono es **el que se
 * cobró**, leído de `pagos`: la cotización guardada no sirve de fuente,
 * porque el retiro la reescribe y durante un tiempo le pisó el abono con la
 * mitad del total real. Ver `abonoCobrado`.
 */
function saldoDe(reserva: ReservaHotel, pagos: readonly Pago[]): number {
  if (!reserva.finReal) return 0;
  const total = cotizarSalidaHotel(reserva, reserva.finReal).total;
  return saldoHotel(total, abonoCobrado(reserva, pagos));
}

export async function saldosPorEmitir(
  repo: RepositorioPatoteca,
): Promise<SaldoPorEmitir[]> {
  const [reservas, pagos] = await Promise.all([
    repo.reservasHotel.listar(),
    repo.pagos.listar(),
  ]);

  return reservas
    .filter(
      (r) =>
        r.estado === "finalizada" &&
        !pagos.some(
          (p) => p.referenciaId === r.id && p.concepto === "saldo_hotel",
        ),
    )
    .map((reserva) => ({ reserva, saldo: saldoDe(reserva, pagos) }))
    .filter((s) => s.saldo > 0)
    .sort((a, b) =>
      (a.reserva.finReal ?? "").localeCompare(b.reserva.finReal ?? ""),
    );
}

export async function emitirSaldoHotel(
  repo: RepositorioPatoteca,
  reservaId: ID,
  ahora: InstanteISO = new Date().toISOString(),
): Promise<Pago> {
  const reserva = await repo.reservasHotel.obtener(reservaId);
  if (!reserva) throw new DecisionImposible(`No existe la reserva ${reservaId}`);

  const pagos = await repo.pagos.listar();
  if (
    pagos.some(
      (p) => p.referenciaId === reservaId && p.concepto === "saldo_hotel",
    )
  ) {
    throw new DecisionImposible("El saldo de esa estadía ya se emitió.");
  }

  const saldo = saldoDe(reserva, pagos);
  if (saldo <= 0) {
    throw new DecisionImposible("Esa estadía no dejó saldo por cobrar.");
  }

  return repo.pagos.crear({
    clienteId: reserva.clienteId,
    concepto: "saldo_hotel",
    referenciaId: reserva.id,
    monto: saldo,
    estado: "pendiente",
    emitidoEn: ahora,
  });
}

/* ── La plata que sale: devoluciones ──────────────────────────────── */

export interface DevolucionPorTransferir {
  pago: Pago;
  cliente: Cliente;
  /** Dónde transferirle. Vacío si el cliente nunca los dejó. */
  cuenta?: Cliente["datosBancarios"];
}

/**
 * Lo que la casa le debe a un cliente y todavía no le transfirió.
 *
 * Un cobro reembolsado con monto en cero NO entra: ese es el caso en que el
 * cliente nunca alcanzó a pagar y anular el cobro ya fue la devolución. Acá
 * solo está la plata que entró y tiene que salir.
 *
 * Existe porque al cancelar le prometemos al dueño una transferencia, y una
 * promesa que nadie ve en ninguna pantalla es una promesa que no se cumple.
 */
export async function devolucionesPorTransferir(
  repo: RepositorioPatoteca,
): Promise<DevolucionPorTransferir[]> {
  const [pagos, clientes] = await Promise.all([
    repo.pagos.listar(),
    repo.clientes.listar(),
  ]);

  return pagos
    .filter(
      (p) =>
        p.estado === "reembolsado" &&
        p.monto > 0 &&
        !p.devolucionTransferidaEn,
    )
    .flatMap((pago) => {
      const cliente = clientes.find((c) => c.id === pago.clienteId);
      if (!cliente) return [];
      return [{ pago, cliente, cuenta: cliente.datosBancarios }];
    })
    .sort((a, b) => a.pago.emitidoEn.localeCompare(b.pago.emitidoEn));
}

/** Deja constancia de que la transferencia salió. */
export async function marcarDevolucionTransferida(
  repo: RepositorioPatoteca,
  pagoId: ID,
  ahora: InstanteISO = new Date().toISOString(),
): Promise<Pago> {
  const pago = await repo.pagos.obtener(pagoId);
  if (!pago) throw new DecisionImposible(`No existe el cobro ${pagoId}`);
  if (pago.devolucionTransferidaEn) {
    throw new DecisionImposible("Esa devolución ya estaba transferida.");
  }
  return repo.pagos.actualizar(pagoId, { devolucionTransferidaEn: ahora });
}

/* ── Todo junto, por cliente ───────────────────────────────────────── */

export type TipoPendiente = "recargo" | "llegada" | "saldo_hotel" | "dia";

export interface Pendiente {
  tipo: TipoPendiente;
  /** La estadía o reserva que lo originó: es con lo que se decide. */
  referenciaId: ID;
  perroId: ID;
  fecha: FechaISO;
  monto: number;
  /** Solo en el retiro tarde: a qué hora se fue de verdad. */
  retiro?: InstanteISO;
  /** Solo en la llegada fuera de horario: a qué hora llegó de verdad. */
  llegada?: InstanteISO;
}

export interface ClienteConPendientes {
  cliente: Cliente;
  pendientes: Pendiente[];
  total: number;
}

/**
 * Las tres colas agrupadas por dueño.
 *
 * Agrupar por cliente y no por perro no es una preferencia de diseño: es que
 * el cobro se le hace a una persona. Un dueño con dos perros que salieron
 * tarde el mismo día es UNA conversación —y una transferencia—, no dos. Con
 * las filas sueltas por perro, quien cobra tiene que ir juntando mentalmente
 * cuáles son del mismo dueño antes de poder escribirle.
 *
 * Los dueños salen ordenados por lo que lleva más tiempo esperando, no por
 * monto: lo que se añeja es lo que se termina no cobrando.
 */
export async function cobrosPendientesPorCliente(
  repo: RepositorioPatoteca,
): Promise<ClienteConPendientes[]> {
  const [recargos, llegadas, saldos, dias, clientes] = await Promise.all([
    recargosPorDecidir(repo),
    llegadasPorDecidir(repo),
    saldosPorEmitir(repo),
    diasPorCobrar(repo),
    repo.clientes.listar(),
  ]);

  const pendientes: Pendiente[] = [
    ...recargos.map(({ estadia, monto, retiro }) => ({
      tipo: "recargo" as const,
      referenciaId: estadia.id,
      perroId: estadia.perroId,
      fecha: estadia.fecha,
      monto,
      retiro,
    })),
    ...llegadas.map(({ referenciaId, perroId, fecha, monto, llegada }) => ({
      tipo: "llegada" as const,
      referenciaId,
      perroId,
      fecha,
      monto,
      llegada,
    })),
    ...saldos.map(({ reserva, saldo }) => ({
      tipo: "saldo_hotel" as const,
      referenciaId: reserva.id,
      perroId: reserva.perroId,
      fecha: fechaISO(reserva.finReal!),
      monto: saldo,
    })),
    ...dias.map(({ estadia, monto }) => ({
      tipo: "dia" as const,
      referenciaId: estadia.id,
      perroId: estadia.perroId,
      fecha: estadia.fecha,
      monto,
    })),
  ];

  const porCliente = new Map<ID, Pendiente[]>();
  const duenoDe = new Map<ID, ID>();
  for (const perro of await repo.perros.listar()) {
    duenoDe.set(perro.id, perro.clienteId);
  }

  for (const pendiente of pendientes) {
    const clienteId = duenoDe.get(pendiente.perroId);
    // Un perro borrado deja sus estadías huérfanas. No hay a quién cobrarle,
    // así que no se muestra: una fila sin dueño no lleva a ninguna acción.
    if (!clienteId) continue;
    porCliente.set(clienteId, [...(porCliente.get(clienteId) ?? []), pendiente]);
  }

  return [...porCliente.entries()]
    .flatMap(([clienteId, suyos]) => {
      const cliente = clientes.find((c) => c.id === clienteId);
      if (!cliente) return [];
      return [{
        cliente,
        pendientes: [...suyos].sort((a, b) => a.fecha.localeCompare(b.fecha)),
        total: suyos.reduce((suma, p) => suma + p.monto, 0),
      }];
    })
    .sort((a, b) =>
      a.pendientes[0].fecha.localeCompare(b.pendientes[0].fecha),
    );
}

/** En palabras del dueño, para el mensaje que le llega. */
const POR_QUE: Record<TipoPendiente, string> = {
  recargo: "el retiro fuera de horario",
  llegada: "la llegada fuera de horario",
  saldo_hotel: "el saldo de la estadía en el hotel",
  dia: "el día de jardín",
};

/**
 * Resuelve un pendiente cobrándolo, sea del tipo que sea, y le avisa al dueño.
 *
 * El aviso va acá adentro y no en la pantalla a propósito: emitir un cobro y
 * avisarlo son el mismo acto. Si fueran dos llamadas separadas, el día que
 * alguien agregue otra pantalla que cobre se le va a olvidar la segunda, y el
 * dueño se va a enterar de un cobro cuando le llegue la cuenta del mes.
 *
 * Lo que el dueño agenda desde el portal NO pasa por acá: ya vio el precio
 * antes de confirmar, y avisarle sería contarle algo que acaba de hacer.
 *
 * Sin `canal` no se manda nada. El cobro se emite igual: un mensaje que no
 * sale no puede ser motivo para no cobrar.
 */
export async function cobrarPendiente(
  repo: RepositorioPatoteca,
  pendiente: Pendiente,
  ahora: InstanteISO = new Date().toISOString(),
  canal?: CanalMensajeria,
): Promise<Pago> {
  const { tipo, referenciaId } = pendiente;
  const pago =
    tipo === "recargo"
      ? await cobrarRecargo(repo, referenciaId, ahora)
      : tipo === "llegada"
        ? await cobrarLlegada(repo, referenciaId, ahora)
        : tipo === "saldo_hotel"
        ? await emitirSaldoHotel(repo, referenciaId, ahora)
        : await emitirDiaDeJardin(repo, referenciaId, ahora);

  if (canal) await avisarDelCobro(repo, canal, pago, POR_QUE[tipo], ahora);
  return pago;
}

/** Los pendientes que son una decisión: se pueden cobrar o perdonar. */
export function sePuedePerdonar(pendiente: Pendiente): boolean {
  return pendiente.tipo === "recargo" || pendiente.tipo === "llegada";
}

/**
 * Perdona un recargo, sea por retiro tarde o por llegada. No avisa: no hay
 * cobro que contarle al dueño.
 */
export async function perdonarPendiente(
  repo: RepositorioPatoteca,
  pendiente: Pendiente,
  ahora: InstanteISO = new Date().toISOString(),
): Promise<Pago> {
  if (pendiente.tipo === "recargo") {
    return perdonarRecargo(repo, pendiente.referenciaId, ahora);
  }
  if (pendiente.tipo === "llegada") {
    return perdonarLlegada(repo, pendiente.referenciaId, ahora);
  }
  throw new DecisionImposible(
    "Eso no se perdona: un saldo o un día ya usado son una deuda, no una decisión.",
  );
}

/**
 * Le manda el aviso al dueño por el canal que esté configurado.
 *
 * Con el canal simulado no toca la red y el mensaje queda igual en la
 * bandeja: cuando se enchufe WhatsApp, lo mismo sale de verdad sin tocar una
 * línea acá. Y si el envío falla, el cobro ya está emitido — queda en la
 * bandeja con su motivo, para reintentarlo.
 */
async function avisarDelCobro(
  repo: RepositorioPatoteca,
  canal: CanalMensajeria,
  pago: Pago,
  motivo: string,
  ahora: InstanteISO,
): Promise<void> {
  const cliente = await repo.clientes.obtener(pago.clienteId);
  if (!cliente) return;

  await despacharArmado(
    repo,
    canal,
    armarMensajeDeCobro({ pago, cliente, motivo, ahora }),
    ahora,
  );
}
