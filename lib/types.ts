/**
 * Modelo de dominio de La Patoteca.
 *
 * Convenciones de fecha:
 * - `FechaISO`  = "2026-09-21"         (un día del calendario en Santiago)
 * - `InstanteISO` = ISO 8601 completo   (un momento exacto, con offset)
 * Nunca mezcles los dos: el día de una estadía es un dato distinto de la hora
 * exacta en que el perro entró.
 */

export type ID = string;
export type FechaISO = string;
export type InstanteISO = string;

import type { TipoPlan, NivelSpa, DuracionPaseo } from "@/lib/config/precios";
import type { TipoVacuna } from "@/lib/config/negocio";

export type { TipoPlan, NivelSpa, DuracionPaseo, TipoVacuna };

/* ── Turnos ────────────────────────────────────────────────────────── */

/**
 * Quién cubre qué horas, qué día.
 *
 * El turno es una promesa de Administración. Al lado se guarda lo que pasó
 * de verdad, y viene de dos fuentes que NO son lo mismo:
 *
 * - `entradaReal` / `salidaReal`: la persona fichó. Es la hora exacta.
 * - Los **rastros** (reportes e incidentes con su nombre y su hora) son un
 *   PISO, no la presencia: si llegó a las 7 y el primer perro a las 8, su
 *   primer rastro es a las 8. No se guardan acá, se deducen al mirar.
 *
 * Se muestran por separado a propósito: juntarlas en "hora de entrada"
 * sería presentar una deducción como un hecho.
 */
export interface Turno {
  id: ID;
  /** La cuenta de quien lo cubre. */
  perfilId: ID;
  fecha: FechaISO;
  /** "07:00" */
  desde: string;
  /** "15:00" */
  hasta: string;
  entradaReal?: InstanteISO;
  salidaReal?: InstanteISO;
  /** Dónde estaba el celular al fichar. Vacío en lo fichado antes de pedirla. */
  entradaUbicacion?: UbicacionDeFichaje;
  salidaUbicacion?: UbicacionDeFichaje;
  nota?: string;
  creadoEn: InstanteISO;
}

/** Por qué un fichaje quedó sin ubicación. */
export type MotivoSinUbicacion =
  | "permiso"
  | "no_disponible"
  | "tiempo"
  | "sin_soporte";

/**
 * Lo que dijo el celular al fichar: el punto con su precisión, o por qué no
 * lo dio. Sin ubicación el fichaje se guarda igual —la hora es lo que
 * importa, y un GPS que falla no puede dejar a alguien sin su entrada—,
 * pero queda el motivo, porque "no dio permiso" y "no encontró señal" no
 * se conversan igual.
 */
export type UbicacionDeFichaje =
  | { lat: number; lng: number; precisionM: number }
  | { sinUbicacion: MotivoSinUbicacion };

export type Rol = "cliente" | "staff" | "admin";
export type Linea = "hotel" | "jardin";

/* ── Clientes y perros ─────────────────────────────────────────────── */

export type Sexo = "macho" | "hembra";

export interface Vacuna {
  tipo: TipoVacuna;
  fechaAplicacion: FechaISO;
  fechaVencimiento: FechaISO;
}

export type EstadoDiaDePrueba =
  | "pendiente"
  | "agendado"
  | "aprobado"
  | "rechazado";

export interface DiaDePrueba {
  estado: EstadoDiaDePrueba;
  fecha?: FechaISO;
  nota?: string;
  /**
   * Aprobado sin venir: ya era cliente antes de la app. La casa lo conoce, y
   * pedirle una evaluación —y $10.000— a un perro que viene hace años sería
   * tratarlo como un desconocido. Ver `aprobarSinDiaDePrueba`.
   */
  yaEraCliente?: boolean;
}

/**
 * El antiparasitario que le dieron y cuánto le dura.
 *
 * De acá sale `desparasitadoHasta`, que es lo que mira la admisión: el dueño
 * dice cuándo se lo dio y qué duración tiene el formato, y la vigencia se
 * calcula (`vigenciaAntiparasitario` en `lib/rules/perro.ts`). Pedirle la
 * fecha de vencimiento sería pedirle que haga la cuenta él.
 */
export interface Antiparasitario {
  ultimaAplicacion: FechaISO;
  /** 1 o 3 meses, que es lo que traen los formatos que se venden. */
  mesesDeDuracion: number;
  marca?: string;
}

export type Comida = "desayuno" | "almuerzo" | "cena";
/**
 * Con qué se mide la porción.
 *
 * "medida" es el medidor que viene en el saco, que es como lo dice la gente;
 * antes se llamaba "scoop" y nadie en Chile pide un scoop de comida.
 */
/**
 * Con qué se mide la porción. Con "otra" no se mide: el dueño lo cuenta
 * con sus palabras en `queCome`. Ninguna lista cubre todo —hay quien da
 * sobres, latas o comida casera pesada a ojo— y quedarse fuera de la lista
 * no puede dejar la ficha a medias.
 */
export type UnidadRacion = "medida" | "g" | "taza" | "otra";

/**
 * Una ración: cuánto come y en qué comidas de esas.
 *
 * Son varias porque hay perros que desayunan media taza y cenan una entera.
 * La mayoría tiene una sola, y por eso la pantalla empieza mostrando una.
 */
export interface Racion {
  cantidad?: number;
  comidas: Comida[];
}

/**
 * Qué come el perro, en campos y no en un párrafo.
 *
 * A la hora de almuerzo nadie lee un texto libre buscando la ración: se mira
 * la marca, cuánto va y en qué comidas. `notas` queda para lo que no cabe en
 * esos campos ("si no come al almuerzo, no insistir").
 *
 * La **medida** es una sola para todas las raciones: un perro no come media
 * taza en la mañana y 200 gramos en la noche, come más o menos de lo mismo.
 *
 * Todo es opcional en el tipo porque los perros cargados antes de que esto
 * existiera no tienen los datos; lo obligatorio al CREAR se valida en
 * `lib/rules/alta-perro.ts`, que es donde la regla se puede cambiar.
 */
export interface Alimentacion {
  marca?: string;
  unidad?: UnidadRacion;
  /** Solo con `unidad: "otra"`: qué come, en palabras del dueño. */
  queCome?: string;
  raciones: Racion[];
  notas?: string;
  /**
   * No come pellet. Lo que sí come va en `mezclarCon`: hay perros con dieta
   * casera o con comida húmeda, y preguntarles la marca de pellet y cuántas
   * tazas es preguntarles por algo que no existe.
   */
  noComePellet?: boolean;
  /** Lo que se le agrega, en palabras del dueño: "133 g de lata". */
  mezclarCon?: string;
  /**
   * No come en La Patoteca. Es distinto de no haber anotado nada: acá la
   * respuesta es "no se le sirve", y el equipo tiene que poder leerla.
   */
  noComeAca?: boolean;
}

export interface Medicamento {
  nombre: string;
  dosis: string;
  frecuencia: string;
}

export interface Alergias {
  tiene: boolean;
  detalle?: string;
}

export interface Perro {
  id: ID;
  clienteId: ID;
  nombre: string;
  raza: string;
  pesoKg: number;
  sexo: Sexo;
  esterilizado: boolean;
  fechaNacimiento?: FechaISO;
  fotoUrl?: string;
  vacunas: Vacuna[];
  /**
   * Hasta cuándo está vigente la desparasitación interna y externa.
   * `undefined` = sin registro: avisa, pero no bloquea (los perros cargados
   * antes de que existiera el campo no tienen por qué quedar rechazados).
   */
  desparasitadoHasta?: FechaISO;
  /** El folleto lo exige explícitamente. `undefined` = sin evaluar. */
  sociable?: boolean;
  diaDePrueba: DiaDePrueba;
  /**
   * Fotos del carnet de vacunación, una por hoja.
   *
   * Son varias porque un carnet real tiene las vacunas repartidas en distintas
   * páginas y con una sola foto siempre falta la que importa.
   */
  carnetVacunasUrls?: string[];
  /** De dónde sale `desparasitadoHasta`. Ver `Antiparasitario`. */
  antiparasitario?: Antiparasitario;
  /** Qué come, cuánto y en qué comidas. Ver `Alimentacion`. */
  alimentacion?: Alimentacion;
  /** Remedios que toma todos los días, con dosis y frecuencia. */
  medicamentos?: Medicamento[];
  /** `undefined` = nunca se preguntó; `{tiene:false}` = el dueño dijo que no. */
  alergias?: Alergias;
  /** Remedios, mañas y cuidados especiales: lo que no se puede olvidar. */
  indicaciones?: string;
  /** Todo lo demás, en texto libre. */
  notas?: string;
  /**
   * Administración lo recibe aunque pase del peso máximo.
   *
   * Guarda hasta cuántos kilos se habilitó: si después la ficha dice que
   * subió más, la excepción ya no cubre ese peso y hay que volver a mirarlo.
   */
  excepcionPeso?: ExcepcionPeso;
  creadoEn: InstanteISO;
}

export interface ExcepcionPeso {
  hastaKg: number;
  habilitadaEn: InstanteISO;
}

/**
 * Dónde devolverle la plata a un cliente.
 *
 * Los pide él cuando cancela algo que ya pagó, y se guardan en su ficha para
 * no volver a pedírselos la próxima vez: nadie se sabe su número de cuenta de
 * memoria y tener que ir a buscarlo es la manera de que la devolución quede
 * a medias.
 *
 * `rut` es del TITULAR, que puede no ser el cliente: hay cuentas a nombre de
 * la pareja o de un familiar, y el banco rechaza la transferencia si el
 * nombre no calza con el RUT.
 */
export interface DatosBancarios {
  titular: string;
  rut: string;
  banco: string;
  tipoDeCuenta: string;
  numero: string;
}

export interface Cliente {
  id: ID;
  nombre: string;
  apellido: string;
  email: string;
  telefono: string;
  comuna: string;
  direccion?: string;
  /** Para devoluciones. Se pide recién cuando hace falta una. */
  datosBancarios?: DatosBancarios;
  creadoEn: InstanteISO;
}

/* ── Cotizaciones ──────────────────────────────────────────────────── */

export interface LineaCotizacion {
  concepto: string;
  detalle?: string;
  monto: number;
}

export interface DescuentoAplicado {
  concepto: string;
  /** Fracción: 0.2 = 20%. */
  porcentaje: number;
  /** Monto descontado, siempre positivo. */
  monto: number;
}

/**
 * Resultado de cualquier cálculo de precio. Siempre trae el desglose completo:
 * el cliente tiene que poder ver de dónde sale cada peso.
 */
export interface Cotizacion {
  lineas: LineaCotizacion[];
  subtotal: number;
  descuentos: DescuentoAplicado[];
  total: number;
  /** Solo en hotel: la fracción del total que se paga al reservar. */
  abono?: number;
}

/* ── Hotel ─────────────────────────────────────────────────────────── */

export type EstadoReserva =
  | "pendiente"
  | "confirmada"
  | "en_curso"
  | "finalizada"
  | "cancelada"
  | "no_show";

export interface ReservaHotel {
  id: ID;
  clienteId: ID;
  perroId: ID;
  inicioProgramado: InstanteISO;
  finProgramado: InstanteISO;
  inicioReal?: InstanteISO;
  finReal?: InstanteISO;
  /** Cuándo se apretó el botón. Ver `EstadiaJardin.inicioMarcadoEn`. */
  inicioMarcadoEn?: InstanteISO;
  /** Quién apretó el botón. Lo firma la base, no el navegador. */
  inicioMarcadoPor?: ID;
  finMarcadoEn?: InstanteISO;
  /** Quién apretó el botón. Lo firma la base, no el navegador. */
  finMarcadoPor?: ID;
  /** Paseos de 30 min contratados durante la estadía. */
  paseosContratados: number;
  /** Paseos de 15 min. Va aparte y no reemplaza al de arriba: las estadías
   *  ya guardadas tienen sus paseos de 30 min en ese campo. */
  paseosCortosContratados?: number;
  estado: EstadoReserva;
  cotizacion: Cotizacion;
  abonoPagado: boolean;
  canceladaEn?: InstanteISO;
  creadaEn: InstanteISO;
}

/* ── Jardín ────────────────────────────────────────────────────────── */

export type EstadoEstadia =
  | "esperada"
  | "presente"
  | "finalizada"
  | "cancelada"
  | "no_show";

export type OrigenEstadia = "dia_suelto" | "plan" | "dia_de_prueba";

/** La unidad de asistencia del jardín: un perro, un día. */
export interface EstadiaJardin {
  id: ID;
  clienteId: ID;
  perroId: ID;
  fecha: FechaISO;
  inicioProgramado: InstanteISO;
  finProgramado: InstanteISO;
  /**
   * Hora real de llegada. Es la que vale para el negocio: de acá y de
   * `finReal` sale el tramo cobrado y el recargo.
   */
  inicioReal?: InstanteISO;
  /** Hora real de retiro. De acá sale el recargo fuera de horario. */
  finReal?: InstanteISO;
  /**
   * Cuándo se APRETÓ el botón, que no es lo mismo que cuándo pasó.
   *
   * El cuidador marca de un toque, y a veces lo hace después: el perro llegó
   * a las 8:00 y él alcanzó a marcarlo a las 8:40, con las manos ocupadas.
   * Entonces corrige la hora y `inicioReal` pasa a ser las 8:00, pero acá
   * queda que se marcó a las 8:40.
   *
   * La diferencia entre las dos no se usa para cobrar —el cobro mira la hora
   * real— pero sí dice qué tan al día se está marcando, que es información
   * sobre la operación y no sobre el perro.
   */
  inicioMarcadoEn?: InstanteISO;
  /** Quién apretó el botón. Lo firma la base, no el navegador. */
  inicioMarcadoPor?: ID;
  finMarcadoEn?: InstanteISO;
  /** Quién apretó el botón. Lo firma la base, no el navegador. */
  finMarcadoPor?: ID;
  origen: OrigenEstadia;
  planId?: ID;
  estado: EstadoEstadia;
  cotizacion?: Cotizacion;
  creadaEn: InstanteISO;
}

/* ── Planes y suscripciones ────────────────────────────────────────── */

export interface PlanComprado {
  id: ID;
  clienteId: ID;
  perroId: ID;
  tipo: TipoPlan;
  /** En el pase libre, los días hábiles que cubre el mes. */
  diasTotales: number;
  diasUsados: number;
  compradoEn: InstanteISO;
  venceEn: FechaISO;
  precio: number;
  /**
   * Los días no son acumulables: comprar un pack nuevo cierra el anterior.
   * Acá queda cuándo se cerró, para que el historial no mienta.
   */
  cerradoEn?: InstanteISO;
  /** Si vino de una suscripción recurrente que se recarga el día 1. */
  suscripcionId?: ID;
  /**
   * Comprado y todavía sin pagar: existe, pero no se puede usar. Se apaga
   * cuando Administración marca pagado su cobro, igual que el abono confirma
   * la reserva de hotel. Ausente es lo mismo que `false`: los planes de
   * antes de este campo, y los que renueva la cuenta del día 1, valen ya.
   */
  porConfirmar?: boolean;
}

export type EstadoSuscripcion = "activa" | "pausada" | "cancelada";

export interface Suscripcion {
  id: ID;
  clienteId: ID;
  perroId: ID;
  tipo: TipoPlan;
  /** Días que se recargan cada mes. Se ignora en el pase libre. */
  diasContratados?: number;
  estado: EstadoSuscripcion;
  creadaEn: InstanteISO;
  proximoCobro: FechaISO;
}

/* ── Servicios spot ────────────────────────────────────────────────── */

export type TipoServicio = "spa" | "paseo" | "traslado";
/**
 * `por_confirmar` es donde nace lo que el dueño agenda desde el portal.
 *
 * El precio que vio es el del afiche y los tres servicios dependen de algo
 * que se verifica con el perro acá —el pelo y el peso en el baño, los
 * kilómetros y la hora en el traslado—, así que la pantalla le promete que
 * le hablamos para confirmar el valor. Pasa a `agendado` cuando
 * Administración fija el precio y emite el cobro.
 */
export type EstadoServicio =
  | "por_confirmar"
  | "agendado"
  | "realizado"
  | "cancelado";

export interface ServicioAgendado {
  id: ID;
  clienteId: ID;
  perroId: ID;
  tipo: TipoServicio;
  fechaHora: InstanteISO;
  /** Solo spa. */
  nivelSpa?: NivelSpa;
  /** Solo paseo. */
  duracionMin?: DuracionPaseo;
  /** Solo paseo: cuántos se compraron. El equipo los reparte. */
  cantidad?: number;
  /** Solo traslado. */
  km?: number;
  /** Solo traslado: el mismo tramo de ida y de vuelta. */
  conRegreso?: boolean;
  estado: EstadoServicio;
  cotizacion: Cotizacion;
  creadoEn: InstanteISO;
}

/* ── Pagos ─────────────────────────────────────────────────────────── */

export type MetodoPago = "webpay" | "transferencia" | "efectivo";
export type EstadoPago = "pendiente" | "pagado" | "vencido" | "reembolsado";

export type ConceptoPago =
  | "dia_de_prueba"
  | "abono_hotel"
  | "saldo_hotel"
  | "dia_suelto"
  /** Retiro tarde del jardín. Lo decide Administración, no nace solo. */
  | "recargo_jardin"
  /**
   * Llegada fuera del horario de atención. Son dos conceptos y no uno para
   * que el tablero sepa a qué línea sumarlo: el perro que llega de noche
   * puede ser de jardín o de hotel.
   */
  | "recargo_llegada_jardin"
  | "recargo_llegada_hotel"
  | "plan"
  | "servicio"
  | "tienda"
  | "cuenta_mensual";

export interface Pago {
  id: ID;
  clienteId: ID;
  concepto: ConceptoPago;
  /** Id de la reserva, estadía, plan, servicio u orden que originó el cobro. */
  referenciaId?: ID;
  /**
   * Si este cobro ya quedó incluido en una cuenta mensual. Deja de ser
   * cobrable por su cuenta: se cobra a través de la cuenta, y contarlo en la
   * cobranza sería cobrarlo dos veces.
   */
  cuentaMensualId?: ID;
  monto: number;
  estado: EstadoPago;
  metodo?: MetodoPago;
  emitidoEn: InstanteISO;
  venceEn?: FechaISO;
  pagadoEn?: InstanteISO;
  /**
   * Cuándo se le transfirió de vuelta al cliente.
   *
   * Solo aplica a un cobro reembolsado que el cliente ALCANZÓ a pagar: si
   * estaba pendiente, anularlo ya fue la devolución y no hay plata que mover.
   * Mientras esté vacío, la plata todavía no sale de la casa.
   */
  devolucionTransferidaEn?: InstanteISO;
}

/**
 * La cuenta que se emite el día 1: junta la renovación de las suscripciones
 * con el consolidado de consumos sueltos del mes anterior.
 */
export interface CuentaMensual {
  id: ID;
  clienteId: ID;
  /** Mes consumido, "2026-08". Se emite el día 1 del mes siguiente. */
  periodo: string;
  emitidaEn: InstanteISO;
  renovaciones: LineaCotizacion[];
  consumos: LineaCotizacion[];
  total: number;
  estado: EstadoPago;
}

/* ── Tienda ────────────────────────────────────────────────────────── */

export type CategoriaProducto =
  | "alimento"
  | "snack"
  | "juguete"
  | "accesorio"
  | "higiene";

export interface Producto {
  id: ID;
  nombre: string;
  descripcion: string;
  categoria: CategoriaProducto;
  precio: number;
  stock: number;
  imagenUrl?: string;
  activo: boolean;
}

export interface ItemCarrito {
  productoId: ID;
  cantidad: number;
}

export interface ItemOrden extends ItemCarrito {
  nombre: string;
  precioUnitario: number;
}

export type EstadoOrden = "pendiente" | "pagada" | "entregada" | "cancelada";

export interface OrdenTienda {
  id: ID;
  clienteId: ID;
  items: ItemOrden[];
  total: number;
  estado: EstadoOrden;
  creadaEn: InstanteISO;
}

/* ── Reportes e incidentes ─────────────────────────────────────────── */

/** Un reporte puede ir a varios perros a la vez (la foto de la manada). */
export interface Reporte {
  id: ID;
  perroIds: ID[];
  fecha: FechaISO;
  nota: string;
  fotoUrl?: string;
  autorStaff: string;
  creadoEn: InstanteISO;
}

export type TipoIncidente =
  | "comportamiento"
  | "salud"
  | "pelea"
  | "escape"
  | "otro";

export type GravedadIncidente = "leve" | "moderado" | "grave";

export interface Incidente {
  id: ID;
  perroId: ID;
  fecha: FechaISO;
  tipo: TipoIncidente;
  gravedad: GravedadIncidente;
  descripcion: string;
  autorStaff: string;
  creadoEn: InstanteISO;
}

/* ── Mensajería saliente ───────────────────────────────────────────── */

export type CanalMensaje = "whatsapp" | "email" | "sms";

/**
 * Estados que reporta WhatsApp Business por webhook. `pendiente` y `enviando`
 * son nuestros; el resto viene del proveedor.
 */
export type EstadoMensaje =
  | "pendiente"
  | "enviando"
  | "enviado"
  | "entregado"
  | "leido"
  | "fallido";

export interface ReferenciaMensaje {
  tipo: "reporte" | "incidente" | "reserva" | "pago";
  id: ID;
}

export interface MensajeSaliente {
  id: ID;
  canal: CanalMensaje;
  clienteId: ID;
  /** Teléfono en E.164, como lo exige WhatsApp: +56912345678. */
  destino: string;
  /** Nombre de la plantilla aprobada en WhatsApp Manager. */
  plantilla: string;
  idioma: string;
  /** Parámetros posicionales de la plantilla, en orden. */
  parametros: string[];
  /** Texto ya armado, para mostrarlo en la app sin volver a renderizar. */
  vistaPrevia: string;
  adjuntoUrl?: string;
  referencia?: ReferenciaMensaje;
  estado: EstadoMensaje;
  intentos: number;
  error?: string;
  /** Id que devolvió el proveedor, para cruzar con sus webhooks. */
  idProveedor?: string;
  creadoEn: InstanteISO;
  actualizadoEn: InstanteISO;
}

/* ── Ocupación ─────────────────────────────────────────────────────── */

/** Un slot de 30 minutos con su carga. */
export interface SlotOcupacion {
  /** Minutos desde la medianoche de Santiago: 450 = 07:30. */
  minutoDelDia: number;
  hotel: number;
  jardin: number;
  total: number;
}

/**
 * Vista unificada que consultan capacidad, calendario y KPIs.
 *
 * OJO: `pico` (máximo simultáneo) y `perrosDistintos` (cuántos pasaron) son
 * números distintos y no intercambiables. El cupo de 25 se mide contra `pico`.
 */
export interface OcupacionDia {
  fecha: FechaISO;
  slots: SlotOcupacion[];
  pico: number;
  picoMinutoDelDia: number;
  perrosDistintos: number;
  perrosHotel: number;
  perrosJardin: number;
}

/* ── Configuración editable desde Administración ───────────────────── */

/**
 * Los campos del alta que Administración puede exigir o no.
 *
 * `NEGOCIO` es una constante de compilación: sirve para lo que no cambia
 * nunca (el máximo de 25 cupos), pero no para algo que la dueña quiera
 * ajustar un martes sin llamar a nadie. Por eso esto vive en el repositorio,
 * como cualquier otro dato.
 */
export type CampoDeAlta =
  | "fechaNacimiento"
  | "foto"
  | "carnetVacunas"
  | "alimentacion"
  | "antiparasitario";

/** Las listas que el formulario ofrece en un desplegable. */
export interface Catalogos {
  razas: string[];
  marcasComida: string[];
  marcasAntiparasitario: string[];
}

export type NombreDeCatalogo = keyof Catalogos;

export interface Configuracion {
  vacunasObligatorias: TipoVacuna[];
  /** Cuánto dura cada vacuna desde que se pone, en meses. */
  duracionVacunasMeses: Record<TipoVacuna, number>;
  camposObligatorios: CampoDeAlta[];
  catalogos: Catalogos;
  /**
   * El WhatsApp de la casa, en E.164. Lo que el dueño ve cuando algo no se
   * resuelve en la app ("escríbenos"). Vacío mientras nadie lo configure.
   */
  whatsappDeContacto: string;
  /** La cuenta donde el dueño paga. Vacía mientras nadie la configure. */
  transferencia: DatosDeTransferencia;
  actualizadoEn: InstanteISO;
}

export interface DatosDeTransferencia {
  titular: string;
  rut: string;
  banco: string;
  tipoDeCuenta: string;
  numero: string;
  /** Adónde mandar el comprobante. */
  email: string;
}

/* ── Avisos para Administración ────────────────────────────────────── */

export interface CambioDeCampo {
  /** Cómo se llama el campo en pantalla: "Peso", "Comida"… */
  campo: string;
  antes?: string;
  despues?: string;
}

/**
 * Un aviso para Administración de algo que hizo el dueño.
 *
 * Guarda el antes y el después de cada campo: "cambió la ficha" no le sirve a
 * nadie; "el peso pasó de 8 a 12 kg" es un dato que puede cambiar la
 * admisión.
 */
export interface Notificacion {
  id: ID;
  clienteId: ID;
  perroId?: ID;
  titulo: string;
  cambios: CambioDeCampo[];
  leida: boolean;
  creadaEn: InstanteISO;
}

/* ── Las tareas diarias del equipo ─────────────────────────────────── */

/**
 * Algo que hay que hacer en la casa, y cuándo toca.
 *
 * La arma Administración. "Cuándo" son tres cosas, que es como la dueña lo
 * piensa: qué días de la semana, cada cuántas semanas, y a qué hora
 * conviene hacerla. La hora es RECOMENDADA: ordena el día del cuidador, no
 * lo cronometra.
 */
export interface TareaDiaria {
  id: ID;
  titulo: string;
  /** El cómo: "3/4 del tanque, una tapita de detergente". */
  instrucciones?: string;
  /** 0 = domingo … 6 = sábado. */
  diasDeLaSemana: number[];
  /**
   * Las horas recomendadas, "HH:mm". Varias significa que ese día se hace
   * varias veces —cambiar las aguas a las 9, a las 14 y a las 19—, y cada
   * una se marca por separado. Vacío es "en algún momento del día".
   */
  horasRecomendadas: string[];
  /** Cada cuántas semanas toca: 1 es todas, 2 es semana por medio. */
  cadaSemanas: number;
  /**
   * Desde qué día existe. Con `cadaSemanas` mayor que 1 es además la semana
   * desde la que se cuenta: sin un punto de partida, "cada dos semanas" no
   * dice cuál de las dos.
   */
  desde: FechaISO;
  /** Archivada en vez de borrada: lo ya marcado sigue teniendo de qué. */
  activa: boolean;
  orden: number;
  creadaEn: InstanteISO;
}

/**
 * Lo que alguien del equipo marcó de una tarea, un día.
 *
 * Hay uno por tarea, día y hora recomendada. Desmarcar no lo borra: lo deja
 * `pendiente`, para que se vea que alguien lo tocó y para que dos
 * celulares no se pisen con un borrado que la base le niega a uno de los
 * dos.
 */
export interface RegistroDeTareaDiaria {
  id: ID;
  tareaId: ID;
  fecha: FechaISO;
  /** La hora recomendada que se marcó, o "" si la tarea no tiene hora. */
  hora: string;
  estado: "hecha" | "pendiente";
  /** El nombre con que firma, igual que en reportes e incidentes. */
  autorStaff: string;
  /** La cuenta. En la nube la pone la base. */
  autorId?: ID;
  marcadoEn: InstanteISO;
}

/**
 * Cómo le fue a un perro con una comida.
 *
 * - `comio`: se comió todo.
 * - `comio_parte`: comió solo una parte; cuánto va en `fraccion`.
 * - `no_comio`: no comió nada, y ya no se le va a ofrecer de nuevo.
 * - `pendiente`: no comió todavía y **queda como tarea**: hay que volver a
 *   ofrecérsela. Es lo que se elige en vez de dar la comida por perdida.
 */
export type ResultadoDeComida = "comio" | "comio_parte" | "no_comio" | "pendiente";

/**
 * Lo que alguien del equipo marcó de la comida de un perro, un día.
 *
 * Hay uno por perro, día y comida. Cambiar de opinión lo actualiza: el
 * que quedó pendiente al almuerzo y comió a las tres pasa a `comio` en el
 * mismo registro, con quién lo marcó por última vez.
 */
export interface RegistroDeComida {
  id: ID;
  perroId: ID;
  fecha: FechaISO;
  comida: Comida;
  resultado: ResultadoDeComida;
  /** Solo con `comio_parte`: cuánto comió del plato, entre 0 y 1. */
  fraccion?: number;
  /** El nombre con que firma, igual que en reportes e incidentes. */
  autorStaff: string;
  /** La cuenta. En la nube la pone la base. */
  autorId?: ID;
  marcadoEn: InstanteISO;
}
