/**
 * El detalle de un cobro, como lo ve el dueño.
 *
 * Un cobro guarda poco: el concepto, el monto y a qué se refiere. Para el
 * dueño eso es "Saldo de hotel, $36.000", que no explica nada: de dónde
 * salió el número, de qué estadía, a qué hora lo retiraron. Y cuando no se
 * entiende, se pregunta por WhatsApp.
 *
 * Acá se arma la explicación juntando el cobro con lo que lo originó —la
 * estadía, la reserva, el plan, el servicio, la compra— que es donde quedó
 * guardado el desglose. Es una función pura: recibe todo y no consulta nada.
 *
 * **Lo que se muestra siempre cuadra con lo que se cobró.** El desglose
 * guardado puede no calzar con el monto: un servicio se cotiza con el valor
 * del afiche y Administración confirma otro, y un retiro tarde decidido con
 * una regla anterior no vale lo que daría la de hoy. En esos casos se dice
 * la diferencia en vez de mostrar una suma que no da.
 */

import { NEGOCIO } from "@/lib/config/negocio";
import { PRECIOS } from "@/lib/config/precios";
import { etiquetaConcepto } from "@/lib/rules/cobro-mensual";
import { nombreDePlan, precioPorDia } from "@/lib/rules/planes";
import { abonoCobrado } from "@/lib/rules/precio-hotel";
import {
  calcularRecargoFueraDeHorario,
  cotizacionDelDiaSinRecargo,
} from "@/lib/rules/precio-jardin";
import { calcularRecargoPorLlegada } from "@/lib/rules/recargo-llegada";
import {
  formatearDiaLargo,
  formatearFecha,
  formatearHora,
  formatearMes,
} from "@/lib/utils/fecha";
import { formatearCLP } from "@/lib/utils/moneda";
import type {
  Cotizacion,
  CuentaMensual,
  DescuentoAplicado,
  EstadiaJardin,
  LineaCotizacion,
  OrdenTienda,
  Pago,
  Perro,
  PlanComprado,
  ReservaHotel,
  ServicioAgendado,
} from "@/lib/types";

/** Todo lo del cliente que puede haber originado un cobro. */
export interface ContextoDeCobros {
  perros: readonly Pick<Perro, "id" | "nombre">[];
  estadias: readonly EstadiaJardin[];
  reservas: readonly ReservaHotel[];
  servicios: readonly ServicioAgendado[];
  planes: readonly PlanComprado[];
  ordenes: readonly OrdenTienda[];
  cuentas: readonly CuentaMensual[];
  /** Todos sus cobros: el saldo de hotel se explica con el abono. */
  pagos: readonly Pago[];
}

export interface DetalleDeCobro {
  /** "Día de jardín de Maia". Reemplaza a la etiqueta seca del concepto. */
  titulo: string;
  /** "Martes 15 de diciembre · llegó 09:10, se fue 18:05". */
  cuando?: string;
  /** Lo que compone el cobro, línea por línea. */
  lineas: LineaCotizacion[];
  descuentos: DescuentoAplicado[];
  /**
   * El total de lo comprado, cuando no es lo que se cobra acá: la estadía
   * entera en un abono, el valor de referencia en un servicio. Con
   * `ajustes` se llega de este número al monto del cobro.
   */
  subtotal?: { etiqueta: string; monto: number };
  /** Lo que se suma o se resta del subtotal: el abono, un ajuste. */
  ajustes: LineaCotizacion[];
  /** Lo que no es un número: por qué se cobró, qué pasa con el resto. */
  notas: string[];
}

const NOMBRE_SERVICIO: Record<ServicioAgendado["tipo"], string> = {
  spa: "Baño",
  paseo: "Paseos",
  traslado: "Traslado",
};

const mayuscula = (texto: string) =>
  texto.charAt(0).toUpperCase() + texto.slice(1);

/**
 * Para quién se escribe. Los números son los mismos; cambia la voz de las
 * notas: al dueño se le habla de tú ("lo cancelaste"), y a Administración
 * se le cuenta lo que pasó ("lo canceló").
 */
export type LectorDelCobro = "dueno" | "casa";

/** Un cobro en cero y reembolsado: se anuló o se perdonó antes de pagarse. */
export function estaAnulado(pago: Pick<Pago, "estado" | "monto">): boolean {
  return pago.estado === "reembolsado" && pago.monto === 0;
}

/** El detalle de un cobro. Nunca falla: sin referencia, dice lo que sabe. */
export function detalleDeCobro(
  pago: Pago,
  contexto: ContextoDeCobros,
  para: LectorDelCobro = "dueno",
): DetalleDeCobro {
  const armado = armar(pago, contexto, para) ?? sinReferencia(pago);

  // Un cobro anulado quedó en cero como constancia. Mostrarle el desglose
  // de lo que valía, con un "ajuste" que lo lleva a cero, sería explicar
  // una cuenta que nadie hizo: se dice qué era y que se anuló. Solo lo ve
  // Administración —al dueño no se le muestran los cobros en cero—.
  if (estaAnulado(pago)) {
    const esRecargo = pago.concepto.startsWith("recargo_");
    return {
      titulo: armado.titulo,
      cuando: armado.cuando,
      lineas: [
        {
          concepto: esRecargo ? "Recargo perdonado" : "Cobro anulado",
          detalle: "Queda en cero como constancia",
          monto: 0,
        },
      ],
      descuentos: [],
      ajustes: [],
      notas: [
        esRecargo
          ? "Se decidió no cobrarlo."
          : "Se anuló antes de pagarse, así que no hay nada que devolver.",
      ],
    };
  }

  return { ...armado, notas: [...armado.notas, ...notasDeEstado(pago, para)] };
}

function armar(
  pago: Pago,
  c: ContextoDeCobros,
  para: LectorDelCobro,
): DetalleDeCobro | null {
  /** La misma frase en las dos voces: la del dueño y la de la casa. */
  const v = (dueno: string, casa: string) => (para === "casa" ? casa : dueno);
  const de = (perroId: string) => {
    const nombre = c.perros.find((p) => p.id === perroId)?.nombre;
    return nombre ? ` de ${nombre}` : "";
  };

  switch (pago.concepto) {
    case "dia_suelto": {
      const estadia = c.estadias.find((e) => e.id === pago.referenciaId);
      if (!estadia) return null;
      return conCotizacion(
        pago,
        {
          titulo: `Día de jardín${de(estadia.perroId)}`,
          cuando: cuandoEstuvo(estadia),
          notas: notasDelDia(estadia, pago, para),
        },
        estadia.cotizacion && cotizacionDelDiaSinRecargo(estadia.cotizacion),
        "Valor del día",
      );
    }

    case "dia_de_prueba": {
      const estadia = c.estadias.find((e) => e.id === pago.referenciaId);
      if (!estadia) return null;
      // Como números, y no como los literales de la config: si algún día
      // el cargo y el día de prueba valen lo mismo, no se puede distinguir
      // uno del otro por el monto y se muestra como el día.
      const cargo: number = PRECIOS.cancelacionTardiaDiaDePrueba;
      const dia: number = PRECIOS.diaDePrueba;
      const esCargo = pago.monto === cargo && cargo !== dia;
      return {
        titulo: `Día de prueba${de(estadia.perroId)}`,
        cuando: `${mayuscula(formatearDiaLargo(estadia.fecha))} · ${formatearHora(estadia.inicioProgramado)}`,
        lineas: [
          esCargo
            ? {
                concepto: "Cargo por avisar con menos de 24 horas",
                detalle: "Por cancelar o cambiar la fecha sobre la hora",
                monto: pago.monto,
              }
            : {
                concepto: "Día de prueba",
                detalle: "Media jornada para conocernos",
                monto: pago.monto,
              },
        ],
        descuentos: [],
        ajustes: [],
        notas: [],
      };
    }

    case "abono_hotel": {
      const reserva = c.reservas.find((r) => r.id === pago.referenciaId);
      if (!reserva) return null;
      const base = {
        titulo: `Hotel${de(reserva.perroId)}: abono para reservar`,
        cuando: `Del ${formatearFecha(reserva.inicioProgramado)} a las ${formatearHora(reserva.inicioProgramado)} al ${formatearFecha(reserva.finProgramado)} a las ${formatearHora(reserva.finProgramado)}`,
      };
      const porcentaje = Math.round(NEGOCIO.hotel.fraccionAbono * 100);
      const nota = v(
        `Es el ${porcentaje}% del valor con que reservaste. El resto se cobra al retiro, según la hora real de salida.`,
        `Es el ${porcentaje}% del valor de la reserva. El resto se cobra al retiro, según la hora real de salida.`,
      );
      const cot = reserva.cotizacion;

      // Si la estadía ya se cerró, el desglose guardado es el de lo que
      // pasó de verdad y puede no ser el de la reserva. Solo se muestra
      // cuando el abono sigue siendo su mitad: con otro total, la suma no
      // daría y el detalle correcto está en el cobro del saldo.
      if (cot.total - pago.monto >= 0 && cot.abono === pago.monto) {
        return {
          ...base,
          lineas: cot.lineas,
          descuentos: cot.descuentos,
          subtotal: { etiqueta: "Total de la estadía", monto: cot.total },
          ajustes:
            cot.total === pago.monto
              ? []
              : [
                  {
                    concepto: "Queda para pagar al retiro",
                    monto: -(cot.total - pago.monto),
                  },
                ],
          notas: [nota],
        };
      }
      return {
        ...base,
        lineas: [{ concepto: "Abono para reservar", monto: pago.monto }],
        descuentos: [],
        ajustes: [],
        notas: [nota],
      };
    }

    case "saldo_hotel": {
      const reserva = c.reservas.find((r) => r.id === pago.referenciaId);
      if (!reserva) return null;
      const abono = abonoCobrado(reserva, c.pagos);
      const cot = reserva.cotizacion;
      const entro = reserva.inicioReal ?? reserva.inicioProgramado;
      const salio = reserva.finReal ?? reserva.finProgramado;
      const base = {
        titulo: `Hotel${de(reserva.perroId)}: saldo de la estadía`,
        cuando: `Del ${formatearFecha(entro)} a las ${formatearHora(entro)} al ${formatearFecha(salio)} a las ${formatearHora(salio)}`,
      };
      if (Math.max(0, cot.total - abono) !== pago.monto) {
        return {
          ...base,
          lineas: [{ concepto: "Saldo de la estadía", monto: pago.monto }],
          descuentos: [],
          ajustes: [],
          notas: [
            v(
              "El saldo se calcula con la hora real de salida, menos el abono que pagaste al reservar.",
              "El saldo se calcula con la hora real de salida, menos el abono de la reserva.",
            ),
          ],
        };
      }
      return {
        ...base,
        lineas: cot.lineas,
        descuentos: cot.descuentos,
        subtotal:
          abono > 0
            ? { etiqueta: "Total de la estadía", monto: cot.total }
            : undefined,
        ajustes:
          abono > 0 ? [{ concepto: "Abono al reservar", monto: -abono }] : [],
        notas: [
          abono > 0
            ? "Se calcula con la hora real de llegada y de salida."
            : "Entró sin reserva, así que no había abono: se cobra la estadía completa.",
        ],
      };
    }

    case "recargo_jardin": {
      const estadia = c.estadias.find((e) => e.id === pago.referenciaId);
      if (!estadia) return null;
      const titulo = `Retiro tarde${de(estadia.perroId)}`;
      const dia = mayuscula(formatearDiaLargo(estadia.fecha));
      if (!estadia.finReal) {
        return unaLinea(titulo, dia, "Retiro tarde", pago.monto);
      }
      const cuando = `${dia} · lo retiraron a las ${formatearHora(estadia.finReal)}`;
      const recargo = calcularRecargoFueraDeHorario(
        estadia.inicioReal ?? estadia.inicioProgramado,
        estadia.finReal,
        estadia.origen,
      );
      // Un retiro decidido con una regla anterior no vale lo que da la de
      // hoy: ahí se muestra el monto que se cobró, sin inventarle la cuenta.
      if (recargo.monto !== pago.monto) {
        return unaLinea(
          titulo,
          cuando,
          "Retiro después del cierre del jardín",
          pago.monto,
        );
      }
      const { horaCierre, horaFinAtencion, minutosBloqueRecargo } =
        NEGOCIO.jardin;
      const lineas: LineaCotizacion[] = [];
      if (recargo.bloques > 0) {
        lineas.push({
          concepto: `${recargo.bloques} ${recargo.bloques === 1 ? "bloque" : "bloques"} de ${minutosBloqueRecargo} minutos después de las ${horaCierre}:00`,
          detalle: `${formatearCLP(PRECIOS.jardin.recargoPlanPorBloque)} cada bloque o fracción`,
          monto: recargo.bloques * PRECIOS.jardin.recargoPlanPorBloque,
        });
      }
      if (recargo.despuesDeAtencion) {
        lineas.push({
          concepto: `Retiro después de las ${horaFinAtencion}:00`,
          detalle: "Pasado el horario de atención",
          monto: PRECIOS.jardin.recargoDespuesDeAtencion,
        });
      }
      return { titulo, cuando, lineas, descuentos: [], ajustes: [], notas: [] };
    }

    case "recargo_llegada_jardin":
    case "recargo_llegada_hotel": {
      const visita =
        pago.concepto === "recargo_llegada_jardin"
          ? c.estadias.find((e) => e.id === pago.referenciaId)
          : c.reservas.find((r) => r.id === pago.referenciaId);
      if (!visita) return null;
      const titulo = `Llegada fuera de horario${de(visita.perroId)}`;
      const llegada = visita.inicioReal ?? visita.inicioProgramado;
      const cuando = `${mayuscula(formatearDiaLargo(llegada))} · llegó a las ${formatearHora(llegada)}`;
      const recargo = visita.inicioReal
        ? calcularRecargoPorLlegada(visita.inicioReal)
        : null;
      return unaLinea(
        titulo,
        cuando,
        recargo && recargo.monto === pago.monto
          ? `Llegada entre las ${recargo.tramo}`
          : "Llegada fuera del horario de atención",
        pago.monto,
        "Después de las 21:00 ya no estamos recibiendo, así que abrir a esa hora tiene un recargo.",
      );
    }

    case "plan": {
      const plan = c.planes.find((p) => p.id === pago.referenciaId);
      if (!plan) return null;
      const porDia = precioPorDia(plan.diasTotales);
      const esPorDias =
        plan.tipo === "dias" && porDia * plan.diasTotales === pago.monto;
      return {
        titulo: `${nombreDePlan(plan)}${de(plan.perroId)}`,
        cuando: `Vale hasta el ${formatearFecha(plan.venceEn)}`,
        lineas: [
          esPorDias
            ? {
                concepto: `${plan.diasTotales} días de jardín`,
                detalle: `${formatearCLP(porDia)} por día`,
                monto: pago.monto,
              }
            : {
                concepto:
                  plan.tipo === "pase_libre"
                    ? "Pase libre del mes"
                    : nombreDePlan(plan),
                detalle:
                  plan.tipo === "pase_libre"
                    ? "Todos los días hábiles"
                    : undefined,
                monto: pago.monto,
              },
        ],
        descuentos: [],
        ajustes: [],
        notas: [
          plan.porConfirmar
            ? v(
                "Se activa cuando recibamos tu pago.",
                "Se activa al marcar este cobro como pagado.",
              )
            : v(
                `Llevas ${plan.diasUsados} de ${plan.diasTotales} días usados.`,
                `Lleva ${plan.diasUsados} de ${plan.diasTotales} días usados.`,
              ),
        ],
      };
    }

    case "servicio": {
      const servicio = c.servicios.find((s) => s.id === pago.referenciaId);
      if (!servicio) return null;
      return conCotizacion(
        pago,
        {
          titulo: `${NOMBRE_SERVICIO[servicio.tipo]}${de(servicio.perroId)}`,
          cuando: `${mayuscula(formatearDiaLargo(servicio.fechaHora))} · ${formatearHora(servicio.fechaHora)}`,
          notas: [],
        },
        servicio.cotizacion,
        "Valor de referencia",
        v(
          "El valor de referencia es el del afiche. El definitivo se confirma con tu perro acá: el pelo y el peso en el baño, los kilómetros y la hora en el traslado.",
          "El valor de referencia es el que vio el dueño al pedirlo. El del cobro es el que se confirmó desde Pagos.",
        ),
      );
    }

    case "tienda": {
      const orden = c.ordenes.find((o) => o.id === pago.referenciaId);
      if (!orden) return null;
      const lineas = orden.items.map((item) => ({
        concepto: item.nombre,
        detalle: `${item.cantidad} × ${formatearCLP(item.precioUnitario)}`,
        monto: item.cantidad * item.precioUnitario,
      }));
      const suma = lineas.reduce((s, l) => s + l.monto, 0);
      return {
        titulo: "Compra en la tienda",
        cuando: mayuscula(formatearDiaLargo(orden.creadaEn)),
        lineas,
        descuentos: [],
        subtotal:
          suma === pago.monto
            ? undefined
            : { etiqueta: "Productos", monto: suma },
        ajustes:
          suma === pago.monto
            ? []
            : [{ concepto: "Ajuste", monto: pago.monto - suma }],
        notas: [],
      };
    }

    case "cuenta_mensual": {
      const cuenta = c.cuentas.find((x) => x.id === pago.referenciaId);
      if (!cuenta) return null;
      const lineas = [...cuenta.renovaciones, ...cuenta.consumos];
      const suma = lineas.reduce((s, l) => s + l.monto, 0);
      return {
        titulo: `Cuenta de ${formatearMes(`${cuenta.periodo}-01`)}`,
        cuando: `Emitida el ${formatearFecha(cuenta.emitidaEn)}`,
        lineas:
          suma === pago.monto
            ? lineas
            : [{ concepto: "Cuenta del mes", monto: pago.monto }],
        descuentos: [],
        ajustes: [],
        notas: [
          v(
            "Junta la renovación de tus planes con lo que quedó sin pagar del mes anterior.",
            "Junta la renovación de sus planes con lo que quedó sin pagar del mes anterior.",
          ),
        ],
      };
    }
  }
}

/* ── Las piezas ────────────────────────────────────────────────────── */

/**
 * Un cobro que sale de un desglose guardado. Si el desglose da el monto, se
 * muestra tal cual; si no, se muestra como referencia y se dice el ajuste,
 * para que la cuenta termine siempre en lo que se cobró.
 */
function conCotizacion(
  pago: Pago,
  base: Pick<DetalleDeCobro, "titulo" | "cuando" | "notas">,
  cotizacion: Cotizacion | undefined,
  etiquetaDelSubtotal: string,
  notaSiCambio?: string,
): DetalleDeCobro {
  if (!cotizacion) {
    return {
      ...base,
      lineas: [{ concepto: base.titulo, monto: pago.monto }],
      descuentos: [],
      ajustes: [],
    };
  }
  if (cotizacion.total === pago.monto) {
    return {
      ...base,
      lineas: cotizacion.lineas,
      descuentos: cotizacion.descuentos,
      ajustes: [],
    };
  }
  return {
    ...base,
    lineas: cotizacion.lineas,
    descuentos: cotizacion.descuentos,
    subtotal: { etiqueta: etiquetaDelSubtotal, monto: cotizacion.total },
    ajustes: [
      {
        concepto: "Ajuste al confirmar el valor",
        monto: pago.monto - cotizacion.total,
      },
    ],
    notas: notaSiCambio ? [...base.notas, notaSiCambio] : base.notas,
  };
}

function unaLinea(
  titulo: string,
  cuando: string,
  concepto: string,
  monto: number,
  nota?: string,
): DetalleDeCobro {
  return {
    titulo,
    cuando,
    lineas: [{ concepto, monto }],
    descuentos: [],
    ajustes: [],
    notas: nota ? [nota] : [],
  };
}

/** Un cobro cuya referencia no se encuentra: se dice lo que hay. */
function sinReferencia(pago: Pago): DetalleDeCobro {
  return {
    titulo: etiquetaConcepto(pago.concepto),
    lineas: [{ concepto: etiquetaConcepto(pago.concepto), monto: pago.monto }],
    descuentos: [],
    ajustes: [],
    notas: [],
  };
}

/** "Martes 15 de diciembre · llegó 09:10, se fue 18:05". */
function cuandoEstuvo(estadia: EstadiaJardin): string {
  const dia = mayuscula(formatearDiaLargo(estadia.fecha));
  if (estadia.inicioReal && estadia.finReal) {
    return `${dia} · llegó a las ${formatearHora(estadia.inicioReal)} y se fue a las ${formatearHora(estadia.finReal)}`;
  }
  if (estadia.inicioReal) {
    return `${dia} · llegó a las ${formatearHora(estadia.inicioReal)}`;
  }
  return `${dia} · de ${formatearHora(estadia.inicioProgramado)} a ${formatearHora(estadia.finProgramado)}`;
}

function notasDelDia(
  estadia: EstadiaJardin,
  pago: Pago,
  para: LectorDelCobro,
): string[] {
  const horas = NEGOCIO.jardin.horasParaCancelarSinCosto;
  const quien = para === "casa" ? "Lo canceló" : "Lo cancelaste";
  if (estadia.estado === "cancelada") {
    // Un día cancelado con su cobro devuelto es el que se canceló a tiempo:
    // decirle "se cobra igual" al lado de "te lo devolvemos" era
    // contradecirse en dos líneas seguidas.
    return [
      pago.estado === "reembolsado"
        ? `${quien} a tiempo, así que este día no se cobra.`
        : `${quien} con menos de ${horas} horas de aviso, así que el día se cobra igual.`,
    ];
  }
  if (estadia.estado === "no_show") {
    return ["Ese día no llegó, y el cupo quedó reservado para él."];
  }
  return [];
}

/** Lo que dice el estado del cobro: cuándo se pagó, o qué pasa con la plata. */
function notasDeEstado(pago: Pago, para: LectorDelCobro): string[] {
  const casa = para === "casa";
  if (pago.estado === "reembolsado") {
    if (pago.devolucionTransferidaEn) {
      const dia = formatearFecha(pago.devolucionTransferidaEn);
      return [casa ? `Devuelto el ${dia}.` : `Te lo devolvimos el ${dia}.`];
    }
    return [
      casa
        ? "Está pagado y hay que devolverlo: aparece en Por devolver."
        : "Te lo vamos a devolver por transferencia.",
    ];
  }
  if (pago.estado === "pagado" && pago.pagadoEn) {
    // A la casa le sirve además por dónde entró la plata.
    const como =
      casa && pago.metodo ? ` por ${NOMBRE_DEL_METODO[pago.metodo]}` : "";
    return [`Pagado el ${formatearFecha(pago.pagadoEn)}${como}.`];
  }
  return [];
}

const NOMBRE_DEL_METODO: Record<NonNullable<Pago["metodo"]>, string> = {
  webpay: "Webpay",
  transferencia: "transferencia",
  efectivo: "efectivo",
};

/**
 * La suma de lo que se muestra. Tiene que dar el monto del cobro: es lo que
 * verifican los tests, con cada concepto y con los datos de la demo.
 */
export function totalMostrado(detalle: DetalleDeCobro): number {
  const suma = (lineas: readonly { monto: number }[]) =>
    lineas.reduce((s, l) => s + l.monto, 0);
  const base =
    detalle.subtotal?.monto ??
    suma(detalle.lineas) - suma(detalle.descuentos);
  return base + suma(detalle.ajustes);
}
