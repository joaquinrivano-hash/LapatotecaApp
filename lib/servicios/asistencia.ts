/**
 * Asistencia del día: lo que hace el staff.
 *
 * Acá se juntan las reglas puras con el repositorio. Las reglas siguen sin
 * saber que existe el almacenamiento, y las pantallas siguen sin calcular
 * precios: piden una acción y reciben el resultado ya cotizado.
 *
 * Sobre los planes: el día del pack se descuenta cuando se AGENDA la estadía,
 * no cuando el perro llega. Si se cancela, se devuelve. Por eso el check-in no
 * toca el saldo.
 */

import { NEGOCIO } from "@/lib/config/negocio";
import {
  evaluarAdmision,
  motivoParaNoRecibirlo,
  type ResultadoAdmision,
} from "@/lib/rules/admision";
import { elegirPlanParaUsar } from "@/lib/rules/planes";
import {
  calcularOcupacionDia,
  ocupantesDeEstadias,
  ocupantesDeReservas,
  verificarCapacidad,
  type OcupanteRango,
  type ResultadoCapacidad,
} from "@/lib/rules/capacidad";
import { indiceDeSegundoPerro } from "@/lib/rules/descuentos";
import {
  abonoCobrado,
  calcularPrecioHotel,
  cotizarSalidaHotel,
  saldoHotel,
} from "@/lib/rules/precio-hotel";
import {
  calcularPrecioJardin,
  calcularRecargoFueraDeHorario,
  recotizarJardin,
} from "@/lib/rules/precio-jardin";
import type { RepositorioPatoteca } from "@/lib/repo/tipos";
import {
  fechaISO,
  instanteEn,
  minutosDelDia,
  rangoFechas,
} from "@/lib/utils/fecha";
import type {
  Cliente,
  Cotizacion,
  EstadiaJardin,
  FechaISO,
  ID,
  InstanteISO,
  OcupacionDia,
  Perro,
  PlanComprado,
  ReservaHotel,
} from "@/lib/types";

export interface DiaDeStaff {
  fecha: FechaISO;
  estadias: EstadiaJardin[];
  reservas: ReservaHotel[];
  perros: Perro[];
  clientes: Cliente[];
  ocupacion: OcupacionDia;
  capacidad: number;
  /** Perros que se esperan y todavía no llegan. */
  esperados: number;
  /** Perros que están adentro ahora. */
  presentes: number;
}

/** Todo lo que necesita la pantalla "Hoy", en una sola pasada. */
export async function cargarDiaDeStaff(
  repo: RepositorioPatoteca,
  fecha: FechaISO,
): Promise<DiaDeStaff> {
  const [estadias, reservas, perros, clientes] = await Promise.all([
    repo.estadiasJardin.porFecha(fecha),
    repo.reservasHotel.enRango(fecha, fecha),
    repo.perros.listar(),
    repo.clientes.listar(),
  ]);

  const ocupantes: OcupanteRango[] = [
    ...ocupantesDeReservas(reservas),
    ...ocupantesDeEstadias(estadias),
  ];

  const esperados =
    estadias.filter((e) => e.estado === "esperada").length +
    reservas.filter(
      (r) => r.estado === "confirmada" || r.estado === "pendiente",
    ).length;

  const presentes =
    estadias.filter((e) => e.estado === "presente").length +
    reservas.filter((r) => r.estado === "en_curso").length;

  return {
    fecha,
    estadias,
    reservas,
    perros,
    clientes,
    ocupacion: calcularOcupacionDia(fecha, ocupantes),
    capacidad: NEGOCIO.capacidad.maximoSimultaneo,
    esperados,
    presentes,
  };
}

/* ── Jardín ────────────────────────────────────────────────────────── */

/**
 * Marca la llegada.
 *
 * `horaReal` existe porque el cuidador a veces marca después: el perro llegó
 * a las 8:00 y él alcanzó a tocar el botón a las 8:40, con las manos
 * ocupadas. Por omisión las dos son el mismo instante, que es el caso normal
 * y el que mantiene el check-in de un toque.
 *
 * Volver a llamarla con otra `horaReal` corrige la llegada sin tocar cuándo
 * se marcó por primera vez: lo que se corrige es el dato, no el registro de
 * que alguien lo anotó tarde.
 *
 * Y corregir **vuelve a cotizar**, igual que el retiro: de la llegada sale
 * el tramo del día. Sin eso, el perro que entró sin reserva marcado a las
 * 20:48 y corregido a las 15:00 seguía valiendo lo de un rato.
 */
export async function registrarLlegadaJardin(
  repo: RepositorioPatoteca,
  estadiaId: ID,
  ahora: InstanteISO = new Date().toISOString(),
  horaReal: InstanteISO = ahora,
  /** Quién apretó el botón. La base lo vuelve a firmar con la sesión. */
  marcadoPor?: ID,
): Promise<EstadiaJardin> {
  const estadia = await repo.estadiasJardin.obtener(estadiaId);

  // La hora de marca se anota SOLO la primera vez. Si ya había una llegada,
  // esto es una corrección y no una marca nueva: ponerle "ahora" le
  // inventaría un atraso a quien solo arregló un dato. Y en una estadía
  // vieja, que nunca tuvo marca, se queda sin ella — "no se sabe" es la
  // respuesta correcta, no la hora en que alguien la editó.
  const esPrimeraMarca = !estadia?.inicioReal;

  // Corregir la llegada de un perro que YA SE FUE no lo trae de vuelta. La
  // primera versión ponía "presente" siempre: arreglar la hora de una
  // jornada cerrada la reabría, el perro volvía a "Adentro" y el cobro se
  // quedaba con el número de antes.
  const yaSeFue = estadia?.estado === "finalizada" && Boolean(estadia.finReal);

  return repo.estadiasJardin.actualizar(estadiaId, {
    inicioReal: horaReal,
    inicioMarcadoEn: esPrimeraMarca ? ahora : estadia?.inicioMarcadoEn,
    // Va con la hora de marca y por el mismo motivo: corregir un dato no
    // es marcar de nuevo, así que la firma se queda con la de la primera vez.
    inicioMarcadoPor: esPrimeraMarca ? marcadoPor : estadia?.inicioMarcadoPor,
    estado: yaSeFue ? "finalizada" : "presente",
    // La primera marca no toca el precio: lo agendado es lo que el dueño
    // vio, y el retiro lo va a cotizar con las horas de verdad. Una
    // corrección sí, porque cambia justamente esas horas.
    ...(estadia && !esPrimeraMarca
      ? {
          cotizacion: recotizarJardin(estadia.cotizacion, {
            inicio: horaReal,
            fin: estadia.finReal ?? estadia.finProgramado,
            origen: estadia.origen,
            retiroEstimado: !estadia.finReal,
          }),
        }
      : {}),
  });
}

export interface ResultadoSalida {
  estadia: EstadiaJardin;
  /** Recargo por retiro tarde, si lo hubo. No se cobra solo: lo decide Administración. */
  recargo: number;
  /**
   * Cuánto se atrasó, para avisarle al cuidador SIN el monto: con plan
   * desde las 19:00, sin plan desde las 21:00. Cero si no hubo recargo.
   */
  minutosDeAtraso: number;
  /** Desde qué hora corre ese atraso: "19:00" o "21:00". */
  atrasoDesde: string;
}

/**
 * Cierra la jornada con la hora REAL de retiro y vuelve a cotizar: de acá sale
 * el recargo fuera de horario, que no se puede saber antes.
 */
export async function registrarSalidaJardin(
  repo: RepositorioPatoteca,
  estadiaId: ID,
  ahora: InstanteISO = new Date().toISOString(),
  /** La hora a la que se fue de verdad, si no es el momento de marcarlo. */
  horaReal: InstanteISO = ahora,
  /** Quién apretó el botón. La base lo vuelve a firmar con la sesión. */
  marcadoPor?: ID,
): Promise<ResultadoSalida> {
  const estadia = await repo.estadiasJardin.obtener(estadiaId);
  if (!estadia) throw new Error(`No existe la estadía ${estadiaId}`);

  const inicio = estadia.inicioReal ?? estadia.inicioProgramado;
  // Todo lo que define plata mira la hora REAL: el tramo del día y el
  // recargo. El momento en que se apretó el botón no cobra nada.
  // Se RE-cotiza, no se cotiza de cero: el descuento de segundo perro se
  // decidió al agendar y acá se conserva.
  const cotizacion = recotizarJardin(estadia.cotizacion, {
    inicio,
    fin: horaReal,
    origen: estadia.origen,
  });

  const recargo = calcularRecargoFueraDeHorario(
    inicio,
    horaReal,
    estadia.origen,
  );

  const actualizada = await repo.estadiasJardin.actualizar(estadiaId, {
    finReal: horaReal,
    finMarcadoEn: estadia.finReal ? estadia.finMarcadoEn : ahora,
    finMarcadoPor: estadia.finReal ? estadia.finMarcadoPor : marcadoPor,
    estado: "finalizada",
    cotizacion,
  });

  // Acá NO se emite ningún cobro, y es el punto del cambio.
  //
  // La jornada ya se pagó por adelantado —el plan al comprarlo, el día
  // suelto al agendarlo—, así que cerrar no deja nada que cobrar por el día.
  // Lo único que puede aparecer es el recargo por retiro tarde, y ese no
  // nace solo: lo decide Administración, que es la que ve el total y la que
  // sabe si al dueño se le perdona el atraso de hoy.
  //
  // Lo que sí tiene que quedar guardado es la hora real de salida, porque de
  // ahí sale el cálculo cuando alguien lo decida. El cuidador registra lo que
  // pasó; cobrarlo es otra decisión y de otra persona.
  return {
    estadia: actualizada,
    recargo: recargo.monto,
    minutosDeAtraso: recargo.minutosDeAtraso,
    atrasoDesde: recargo.desde,
  };
}

/* ── Hotel ─────────────────────────────────────────────────────────── */

export async function registrarLlegadaHotel(
  repo: RepositorioPatoteca,
  reservaId: ID,
  ahora: InstanteISO = new Date().toISOString(),
  horaReal: InstanteISO = ahora,
  /** Quién apretó el botón. La base lo vuelve a firmar con la sesión. */
  marcadoPor?: ID,
): Promise<ReservaHotel> {
  const reserva = await repo.reservasHotel.obtener(reservaId);

  // Igual que en el jardín: corregir la llegada de una estadía ya cerrada
  // no la reabre.
  const cerrada =
    reserva?.estado === "finalizada" && reserva.finReal ? reserva : null;

  return repo.reservasHotel.actualizar(reservaId, {
    inicioReal: horaReal,
    inicioMarcadoEn: reserva?.inicioReal ? reserva.inicioMarcadoEn : ahora,
    inicioMarcadoPor: reserva?.inicioReal
      ? reserva.inicioMarcadoPor
      : marcadoPor,
    estado: cerrada ? "finalizada" : "en_curso",
    // Y si ya se fue, vuelve a cotizar: de la llegada salen las noches. El
    // saldo se calcula igual con las horas reales al emitirlo, pero el
    // desglose guardado tiene que decir lo mismo que se va a cobrar.
    ...(cerrada
      ? {
          cotizacion: cotizarSalidaHotel(
            { ...cerrada, inicioReal: horaReal },
            cerrada.finReal!,
          ),
        }
      : {}),
  });
}

export interface ResultadoSalidaHotel {
  reserva: ReservaHotel;
  /**
   * Diferencia contra lo que estaba cotizado hasta ahora. Positiva = se pasó.
   *
   * En la primera salida eso es lo cotizado al reservar. Al corregir la hora
   * es contra la salida anterior: lo reservado ya no está guardado.
   */
  diferencia: number;
  /**
   * Lo que queda por cobrar contra el abono. Está CALCULADO, no emitido: el
   * cobro lo crea Administración desde el backoffice, y lo vuelve a calcular
   * ahí con el cobro del abono a la vista (`saldosPorEmitir`).
   */
  saldoPorCobrar: number;
}

/**
 * Cierra la estadía con la hora REAL de retiro y vuelve a cotizar.
 *
 * Se RE-cotiza, no se cotiza de cero: cambian las noches y las horas
 * adicionales, y se conservan el descuento de segundo perro, los paseos de
 * las dos duraciones y el abono que se acordó al reservar (`recotizarHotel`).
 */
export async function registrarSalidaHotel(
  repo: RepositorioPatoteca,
  reservaId: ID,
  ahora: InstanteISO = new Date().toISOString(),
  /** La hora a la que se lo llevaron de verdad. */
  horaReal: InstanteISO = ahora,
  /** Quién apretó el botón. La base lo vuelve a firmar con la sesión. */
  marcadoPor?: ID,
): Promise<ResultadoSalidaHotel> {
  const reserva = await repo.reservasHotel.obtener(reservaId);
  if (!reserva) throw new Error(`No existe la reserva ${reservaId}`);

  const cotizacionAnterior = reserva.cotizacion;
  const cotizacion = cotizarSalidaHotel(reserva, horaReal);

  // Se leen ANTES de escribir la salida: si esta lectura falla, que falle
  // sin dejar la estadía cerrada y a quien la marcó mirando un error.
  const pagos = await repo.pagos.porCliente(reserva.clienteId);

  const actualizada = await repo.reservasHotel.actualizar(reservaId, {
    finReal: horaReal,
    finMarcadoEn: reserva.finReal ? reserva.finMarcadoEn : ahora,
    finMarcadoPor: reserva.finReal ? reserva.finMarcadoPor : marcadoPor,
    estado: "finalizada",
    cotizacion,
  });

  // Lo que queda es el total con la hora real de salida menos el abono que
  // se cobró al reservar. El abono sale del COBRO y no de la cotización: es
  // lo que el dueño pagó, y marcar la salida dos veces no lo mueve. Quien no
  // ve los abonos —el cuidador— lo recibe de la cotización, que lo conserva.
  const saldoPorCobrar = saldoHotel(
    cotizacion.total,
    abonoCobrado(reserva, pagos),
  );

  // Igual que en el jardín: el cuidador registra la salida y el saldo queda
  // calculado, pero el cobro lo emite Administración desde el backoffice. El
  // que recibe al perro en la puerta no emite documentos.
  return {
    reserva: actualizada,
    diferencia: cotizacion.total - cotizacionAnterior.total,
    saldoPorCobrar,
  };
}

/* ── Ingreso no planificado ────────────────────────────────────────── */

/**
 * El perro que llega sin reserva.
 *
 * Pasa: el dueño se complicó y aparece con el perro en la puerta. La decisión
 * de aceptarlo la toma una persona que está mirando al perro, no el sistema.
 * Lo que hace la app es mostrarle lo que necesita saber antes de decidir
 * —si queda cupo, si las vacunas están al día, si tiene plan con saldo— y
 * después registrar la realidad.
 *
 * Si el sistema bloqueara el registro, el perro igual estaría adentro y la
 * ocupación del día quedaría mal contada. Eso es peor que el problema que el
 * bloqueo intenta evitar.
 */

export interface OpcionesIngreso {
  perroId: ID;
  ahora?: InstanteISO;
  /** Hora estimada de retiro, en minutos del día. Por defecto, el cierre. */
  finEstimadoMinutos?: number;
  /**
   * Se queda a dormir: entra como **noche de hotel**, no como día de jardín.
   * Lo decidió la dueña el 16-12-2026, para el perro que llega de noche sin
   * reserva y se queda; vale igual para el que llega de día.
   */
  seQuedaADormir?: boolean;
  /** Quién lo registró. Es su marca de llegada, igual que en un check-in. */
  marcadoPor?: ID;
}

export interface RevisionIngreso {
  perro: Perro;
  cliente: Cliente | null;
  /** Jardín por el día, u hotel si se queda a dormir. */
  linea: "jardin" | "hotel";
  /** Si ya tenía una estadía hoy: entonces no es un ingreso nuevo. */
  estadiaExistente: EstadiaJardin | null;
  /**
   * Si ya tiene hotel en esas horas. Tampoco es un ingreso nuevo: es una
   * reserva a la que le falta marcar la llegada.
   */
  reservaExistente: ReservaHotel | null;
  admision: ResultadoAdmision;
  capacidad: ResultadoCapacidad;
  cuposDisponibles: number;
  /** Plan vigente con saldo, si lo tiene: la jornada sale gratis. */
  planDisponible: PlanComprado | null;
  cotizacionEstimada: Cotizacion;
  inicio: InstanteISO;
  fin: InstanteISO;
  /** true si no hay ningún reparo. Con reparos igual se puede forzar. */
  sinReparos: boolean;
}

/** Todo lo que el staff necesita ver antes de dejar entrar a un perro. */
export async function revisarIngreso(
  repo: RepositorioPatoteca,
  {
    perroId,
    ahora = new Date().toISOString(),
    finEstimadoMinutos,
    seQuedaADormir = false,
  }: OpcionesIngreso,
): Promise<RevisionIngreso> {
  const perro = await repo.perros.obtener(perroId);
  if (!perro) throw new Error(`No existe el perro ${perroId}`);

  const linea = seQuedaADormir ? "hotel" : "jardin";
  const fecha = fechaISO(ahora);
  // El que se queda a dormir paga un bloque de hotel, así que eso es lo que
  // se estima que se queda: no hay otra hora honesta que poner, y un retiro
  // antes sale al mismo precio. El cupo se revisa hasta ahí, cruzando el día.
  const fin =
    linea === "hotel"
      ? new Date(
          new Date(ahora).getTime() + NEGOCIO.hotel.horasPorBloque * 3_600_000,
        ).toISOString()
      : instanteEn(fecha, finEstimadoMinutos ?? NEGOCIO.jardin.horaCierre * 60);
  const hasta = fechaISO(fin);

  const [cliente, estadiasDelDia, estadiasDespues, reservas, planes] =
    await Promise.all([
      repo.clientes.obtener(perro.clienteId),
      repo.estadiasJardin.porFecha(fecha),
      hasta > fecha
        ? repo.estadiasJardin.enRango(fecha, hasta)
        : Promise.resolve([]),
      repo.reservasHotel.enRango(fecha, hasta),
      // El plan de jardín no cubre una noche de hotel.
      linea === "jardin" ? repo.planes.porPerro(perroId) : Promise.resolve([]),
    ]);

  const planDisponible = elegirPlanParaUsar(planes, perroId, fecha);
  const origen: EstadiaJardin["origen"] = planDisponible ? "plan" : "dia_suelto";

  // El segundo perro del mismo dueño en el día tiene su descuento.
  const indicePerro = indiceDeSegundoPerro(
    estadiasDelDia,
    perro.clienteId,
    perroId,
  );

  const existentes: OcupanteRango[] = [
    ...ocupantesDeReservas(reservas),
    ...ocupantesDeEstadias(
      // `enRango` ya trae el día de hoy cuando se mira más allá.
      hasta > fecha ? estadiasDespues : estadiasDelDia,
    ),
  ];

  const capacidad = verificarCapacidad(
    [{ perroId, linea, inicio: ahora, fin }],
    existentes,
  );

  const admision = evaluarAdmision(perro, { fecha });

  const cotizacionEstimada =
    linea === "hotel"
      ? {
          ...calcularPrecioHotel({ inicio: ahora, fin, indicePerro }),
          // Sin abono: nadie reservó. La noche entera queda en el saldo, que
          // Administración emite cuando se va, igual que el día del perro
          // sin reserva. Con `abono: 0` el retiro y la cola de saldos ven
          // que no hay nada que restar.
          abono: 0,
        }
      : // El retiro es una estimación, así que acá no hay recargo: sale de
        // la hora real de salida, cuando ocurra.
        calcularPrecioJardin({
          inicio: ahora,
          fin,
          origen,
          indicePerro,
          retiroEstimado: true,
        });

  return {
    perro,
    cliente,
    linea,
    estadiaExistente:
      estadiasDelDia.find(
        (e) => e.perroId === perroId && e.estado !== "cancelada",
      ) ?? null,
    reservaExistente:
      reservas.find(
        (r) =>
          r.perroId === perroId &&
          (r.estado === "pendiente" ||
            r.estado === "confirmada" ||
            r.estado === "en_curso") &&
          r.inicioProgramado < fin &&
          (r.finReal ?? r.finProgramado) > ahora,
      ) ?? null,
    admision,
    capacidad,
    // El día más lleno de los que toca: para una noche, también mañana.
    cuposDisponibles: Math.max(
      0,
      NEGOCIO.capacidad.maximoSimultaneo -
        Math.max(
          ...rangoFechas(fecha, hasta).map(
            (dia) => calcularOcupacionDia(dia, existentes).pico,
          ),
        ),
    ),
    planDisponible,
    cotizacionEstimada,
    inicio: ahora,
    fin,
    sinReparos: admision.admitido && capacidad.hayCupo,
  };
}

export interface ResultadoIngreso {
  estadia: EstadiaJardin;
  /** El plan al que se le descontó el día, si se usó uno. */
  planUsado: PlanComprado | null;
  revision: RevisionIngreso;
}

export class IngresoBloqueado extends Error {
  constructor(
    mensaje: string,
    readonly revision: RevisionIngreso,
  ) {
    super(mensaje);
    this.name = "IngresoBloqueado";
  }
}

/**
 * Lo que no deja registrar a un perro sin reserva, sea por el día o por la
 * noche. Lo único que no se fuerza es lo que no es una decisión.
 */
function revisarAntesDeRegistrar(
  revision: RevisionIngreso,
  forzar: boolean | undefined,
): void {
  if (revision.estadiaExistente) {
    throw new IngresoBloqueado(
      `${revision.perro.nombre} ya está agendado hoy.`,
      revision,
    );
  }
  if (revision.reservaExistente) {
    throw new IngresoBloqueado(
      `${revision.perro.nombre} ya tiene hotel en esas horas.`,
      revision,
    );
  }

  // Esto NO se fuerza, a diferencia de los demás reparos. El ingreso no
  // planificado es para perros que ya son clientes: a uno nuevo todavía
  // nadie lo vio con los otros, y la jornada completa en la casa es
  // justamente lo que el día de prueba evalúa antes de permitirla. Dejarlo
  // entrar por acá sería saltarse la evaluación, no decidir sobre ella.
  const motivo = motivoParaNoRecibirlo(revision.perro);
  if (motivo) {
    throw new IngresoBloqueado(
      `${revision.perro.nombre} todavía no es cliente: ${motivo.toLowerCase()}.`,
      revision,
    );
  }

  if (!revision.sinReparos && !forzar) {
    throw new IngresoBloqueado(
      `${revision.perro.nombre} no cumple algún requisito o no hay cupo.`,
      revision,
    );
  }
}

/**
 * Registra al perro que llegó sin reserva, ya adentro y con la hora real.
 *
 * Con reparos (admisión o cupo) hay que pasar `forzar`: así el override queda
 * siendo una decisión explícita de quien está mirando al perro, y no un
 * descuido del sistema.
 */
export async function registrarIngreso(
  repo: RepositorioPatoteca,
  opciones: Omit<OpcionesIngreso, "seQuedaADormir"> & { forzar?: boolean },
): Promise<ResultadoIngreso> {
  const revision = await revisarIngreso(repo, {
    ...opciones,
    seQuedaADormir: false,
  });
  revisarAntesDeRegistrar(revision, opciones.forzar);

  const { perro, planDisponible, inicio, fin, cotizacionEstimada } = revision;

  // El día del pack se descuenta al agendar, y acá agendar y llegar son el
  // mismo momento.
  let planUsado: PlanComprado | null = null;
  if (planDisponible) {
    planUsado = await repo.planes.actualizar(planDisponible.id, {
      diasUsados: planDisponible.diasUsados + 1,
    });
  }

  const estadia = await repo.estadiasJardin.crear({
    clienteId: perro.clienteId,
    perroId: perro.id,
    fecha: fechaISO(inicio),
    inicioProgramado: inicio,
    finProgramado: fin,
    inicioReal: inicio,
    // Registrarlo ES marcar su llegada. Sin esto la marca quedaba vacía, y
    // al corregir la hora ya no se sabía cuándo se había apretado el botón
    // ni quién: justo lo que la planilla de turnos cuenta como rastro.
    inicioMarcadoEn: inicio,
    inicioMarcadoPor: opciones.marcadoPor,
    origen: planDisponible ? "plan" : "dia_suelto",
    planId: planDisponible?.id,
    estado: "presente",
    cotizacion: cotizacionEstimada,
    creadaEn: inicio,
  });

  // Tampoco se cobra acá, y por la misma razón que el cierre: el cuidador no
  // emite documentos.
  //
  // "Por adelantado" tiene sentido cuando alguien reserva con anticipación y
  // elige pagar antes. Un perro que aparece en la puerta no puede pagar por
  // adelantado un día que ya empezó, así que su jornada queda registrada y
  // Administración la emite después, junto con lo demás. Si se olvidara, no
  // se pierde: aparece en la cola de días por cobrar hasta que alguien la
  // emita.
  return { estadia, planUsado, revision };
}

export interface ResultadoNoche {
  reserva: ReservaHotel;
  revision: RevisionIngreso;
}

/**
 * Registra al perro sin reserva que **se queda a dormir**: paga noche de
 * hotel, no un día de jardín por horas. Lo decidió la dueña el 16-12-2026.
 *
 * Entra como una estadía de hotel ya en curso, sin abono —nadie reservó— y
 * sin cobro: cuando se va, el retiro la vuelve a cotizar con la hora real y
 * la noche entera aparece en "saldos de hotel" para que Administración la
 * emita, igual que el día del perro sin reserva. Si llegó después de las
 * 21:00, el recargo por llegada queda para decidir como en cualquier hotel.
 *
 * Y tiene que ser hotel desde que entra, no un día de jardín que se
 * convierte al irse: el hotel cruza días y el jardín no. Una jornada que
 * sigue abierta al día siguiente no aparece en el Hoy de mañana, y el cupo
 * de la noche quedaría sin contar.
 */
export async function registrarNocheSinReserva(
  repo: RepositorioPatoteca,
  opciones: Omit<OpcionesIngreso, "seQuedaADormir" | "finEstimadoMinutos"> & {
    forzar?: boolean;
  },
): Promise<ResultadoNoche> {
  const revision = await revisarIngreso(repo, {
    ...opciones,
    seQuedaADormir: true,
  });
  revisarAntesDeRegistrar(revision, opciones.forzar);

  const { perro, inicio, fin, cotizacionEstimada } = revision;

  const reserva = await repo.reservasHotel.crear({
    clienteId: perro.clienteId,
    perroId: perro.id,
    inicioProgramado: inicio,
    finProgramado: fin,
    inicioReal: inicio,
    // Registrarlo es marcar su llegada, igual que en el jardín.
    inicioMarcadoEn: inicio,
    inicioMarcadoPor: opciones.marcadoPor,
    paseosContratados: 0,
    estado: "en_curso",
    cotizacion: cotizacionEstimada,
    abonoPagado: false,
    creadaEn: inicio,
  });

  return { reserva, revision };
}

/**
 * Opciones de hora de retiro para el ingreso no planificado.
 *
 * La media jornada se redondea a la media hora siguiente: nadie dice "lo paso
 * a buscar a las 17:08". Además el tramo corto define el precio, así que la
 * hora tiene que ser una que el dueño pueda cumplir.
 */
export function opcionesDeRetiro(
  ahora: InstanteISO = new Date().toISOString(),
): { etiqueta: string; minutos: number }[] {
  const cierre = NEGOCIO.jardin.horaCierre * 60;
  const ahoraMin = minutosDelDia(ahora);
  const media = Math.min(
    cierre,
    Math.ceil((ahoraMin + NEGOCIO.jardin.horasJornadaCorta * 60 - 60) / 30) * 30,
  );

  const futuras = [
    { etiqueta: "Media jornada", minutos: media },
    { etiqueta: "Jornada completa", minutos: cierre },
  ].filter(
    (opcion, i, todas) =>
      opcion.minutos > ahoraMin &&
      todas.findIndex((o) => o.minutos === opcion.minutos) === i,
  );

  // NUNCA se devuelve vacío, y eso no es una comodidad para la pantalla.
  // Pasado el cierre las dos opciones quedan en el pasado, y con la lista
  // vacía quien llamaba se inventaba una hora de retiro —el cierre— que ya
  // había ocurrido: la estadía nacía terminando ANTES de empezar y el día
  // desaparecía del calendario, porque un rango invertido no ocupa ninguna
  // franja. Esto era el origen de esos rangos al revés, no un dato corrupto.
  //
  // El perro que llega después del cierre es una excepción y lo buscan
  // luego, así que la estimación honesta es la hora siguiente.
  if (futuras.length > 0) return futuras;

  return [
    {
      etiqueta: "En una hora",
      minutos: Math.min(24 * 60, Math.ceil((ahoraMin + 60) / 30) * 30),
    },
  ];
}

/** Marca que el perro no llegó. No cobra nada. */
export async function marcarNoLlego(
  repo: RepositorioPatoteca,
  estadiaId: ID,
): Promise<EstadiaJardin> {
  return repo.estadiasJardin.actualizar(estadiaId, { estado: "no_show" });
}

/** Deshace un check-in hecho por error. */
export async function deshacerLlegadaJardin(
  repo: RepositorioPatoteca,
  estadiaId: ID,
): Promise<EstadiaJardin> {
  return repo.estadiasJardin.actualizar(estadiaId, {
    inicioReal: undefined,
    estado: "esperada",
  });
}

/** El día de Santiago que el staff está mirando. */
export function hoyDelStaff(ahora: InstanteISO = new Date().toISOString()) {
  return fechaISO(ahora);
}
