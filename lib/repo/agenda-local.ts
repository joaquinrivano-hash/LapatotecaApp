/**
 * Agendar, comprar, cancelar y mover, en el prototipo.
 *
 * Es la gemela de las funciones de
 * `supabase/migrations/20261022150000_cambios_de_agenda.sql` y
 * `20261022160000_planes_y_dia_de_prueba.sql`: mismas reglas,
 * mismo orden y los mismos rechazos. Allá existen porque el dueño no puede
 * tocar un cobro y el cambio tiene que pasar entero por la base; acá todo
 * vive en el navegador, así que es la misma secuencia escrita sobre las
 * colecciones.
 *
 * Si cambias una, cambia la otra. Los tests de `registro` y `reservas`
 * corren sobre esta; `supabase/pruebas/aislamiento.sh`, sobre aquella.
 */

import { NEGOCIO } from "@/lib/config/negocio";
import { PRECIOS } from "@/lib/config/precios";
import { ErrorRepositorio } from "@/lib/repo/error";
import type { AgendaRepo, RepositorioPatoteca } from "@/lib/repo/tipos";
import {
  aDevolverAlCancelar,
  cobroDelDiaDePrueba,
  politicaDeCancelacion,
} from "@/lib/rules/dia-de-prueba";
import { indiceDeSegundoPerro } from "@/lib/rules/descuentos";
import {
  comprarPlan,
  esDiaHabil,
  MENSAJE_PLAN_POR_CONFIRMAR,
  planPorConfirmar,
  planVigente,
} from "@/lib/rules/planes";
import { calcularPrecioHotel } from "@/lib/rules/precio-hotel";
import {
  calcularDevolucionJardin,
  calcularPrecioJardin,
} from "@/lib/rules/precio-jardin";
import { fechaISO } from "@/lib/utils/fecha";
import type { EstadiaJardin, ID, ItemOrden, PlanComprado } from "@/lib/types";

const ms = (instante: string) => new Date(instante).getTime();

type Colecciones = Pick<
  RepositorioPatoteca,
  | "estadiasJardin"
  | "pagos"
  | "perros"
  | "planes"
  | "reservasHotel"
  | "productos"
  | "ordenes"
>;

export function crearAgendaLocal(repo: Colecciones): AgendaRepo {
  /** El día, si todavía se puede cambiar. Un perro que ya llegó, no. */
  async function esperada(
    estadiaId: ID,
    queSeHace: "cancelar" | "cambiar",
  ): Promise<EstadiaJardin> {
    const estadia = await repo.estadiasJardin.obtener(estadiaId);
    if (!estadia) throw new ErrorRepositorio("No existe ese día.");
    if (estadia.estado !== "esperada") {
      throw new ErrorRepositorio(`Ese día ya no se puede ${queSeHace}.`);
    }
    return estadia;
  }

  function exigirDiaDePrueba(estadia: EstadiaJardin): void {
    if (estadia.origen !== "dia_de_prueba") {
      throw new ErrorRepositorio("Ese día no es un día de prueba.");
    }
  }

  return {
    async agendarDiaDePrueba(perroId, horario, cotizacion, ahora) {
      const perro = await repo.perros.obtener(perroId);
      if (!perro) throw new ErrorRepositorio("No existe ese perro.");
      // Solo desde "pendiente": agendado ya lo tiene tomado, y aprobado o
      // rechazado ya pasó por la casa.
      if (perro.diaDePrueba.estado !== "pendiente") {
        throw new ErrorRepositorio("Este perrito ya tiene su día de prueba tomado.");
      }
      // Media jornada, ni más ni menos: un día de prueba de doce horas sería
      // un día completo al precio de la evaluación.
      if (
        ms(horario.inicio) <= ms(ahora) ||
        ms(horario.fin) - ms(horario.inicio) !==
          NEGOCIO.diaDePrueba.horasDeEstadia * 3_600_000 ||
        fechaISO(horario.inicio) !== horario.fecha
      ) {
        throw new ErrorRepositorio("Esa hora no sirve para el día de prueba.");
      }
      // La cotización es la que vio el dueño; lo que se cobra lo pone la
      // regla. Si no calzan, alguien la tocó en el camino.
      if (cotizacion.total !== PRECIOS.diaDePrueba) {
        throw new ErrorRepositorio("El precio del día de prueba no calza.");
      }

      const estadia = await repo.estadiasJardin.crear({
        clienteId: perro.clienteId,
        perroId,
        fecha: horario.fecha,
        inicioProgramado: horario.inicio,
        finProgramado: horario.fin,
        origen: "dia_de_prueba",
        estado: "esperada",
        cotizacion,
        creadaEn: ahora,
      });

      // Se cobra al agendar, y nace pendiente: Administración lo marca
      // pagado cuando llega la transferencia.
      const pago = await repo.pagos.crear({
        clienteId: perro.clienteId,
        concepto: "dia_de_prueba",
        referenciaId: estadia.id,
        monto: PRECIOS.diaDePrueba,
        estado: "pendiente",
        emitidoEn: ahora,
        venceEn: horario.fecha,
      });

      const agendado = await repo.perros.actualizar(perroId, {
        diaDePrueba: { estado: "agendado", fecha: horario.fecha },
      });

      return { estadia, pago, perro: agendado };
    },

    async agendarDiaConPlan(planId, horario, cotizacion, ahora) {
      const plan = await repo.planes.obtener(planId);
      if (!plan) throw new ErrorRepositorio("No existe ese plan.");
      if (planPorConfirmar(plan, horario.fecha)) {
        throw new ErrorRepositorio(MENSAJE_PLAN_POR_CONFIRMAR);
      }
      if (!planVigente(plan, horario.fecha)) {
        throw new ErrorRepositorio("Ese plan ya no cubre ese día.");
      }
      if (NEGOCIO.planes.soloDiasHabiles && !esDiaHabil(horario.fecha)) {
        throw new ErrorRepositorio("Los días del plan se usan de lunes a viernes.");
      }
      if (
        horario.fecha < fechaISO(ahora) ||
        ms(horario.fin) <= ms(horario.inicio) ||
        fechaISO(horario.inicio) !== horario.fecha
      ) {
        throw new ErrorRepositorio("Esa hora no sirve para un día de jardín.");
      }
      // Un perro no tiene dos jornadas el mismo día, y menos dos días del pack.
      const delDia = await repo.estadiasJardin.porFecha(horario.fecha);
      if (
        delDia.some((e) => e.perroId === plan.perroId && e.estado !== "cancelada")
      ) {
        throw new ErrorRepositorio("Ese perro ya tiene el día agendado.");
      }

      // El día del pack se descuenta al AGENDAR, no cuando el perro llega. Y
      // van juntos: un día creado sin descontar sería gratis.
      const estadia = await repo.estadiasJardin.crear({
        clienteId: plan.clienteId,
        perroId: plan.perroId,
        fecha: horario.fecha,
        inicioProgramado: horario.inicio,
        finProgramado: horario.fin,
        origen: "plan",
        planId,
        estado: "esperada",
        cotizacion,
        creadaEn: ahora,
      });
      const descontado = await repo.planes.actualizar(planId, {
        diasUsados: plan.diasUsados + 1,
      });

      return { estadia, plan: descontado };
    },

    async comprarPlan(perroId, compra, ahora) {
      const perro = await repo.perros.obtener(perroId);
      if (!perro) throw new ErrorRepositorio("No existe ese perro.");

      const { plan, cerrados } = comprarPlan({
        id: "pendiente",
        clienteId: perro.clienteId,
        perroId,
        tipo: compra.tipo,
        dias: compra.dias,
        compradoEn: ahora,
        // Nace esperando el pago: se usa recién cuando se marca pagado.
        porConfirmar: true,
        planesActuales: await repo.planes.porPerro(perroId),
      });

      // Los días no son acumulables: comprar uno nuevo cierra el anterior.
      if (cerrados.length > 0) await repo.planes.guardarVarios(cerrados);

      // Y el que se cierra sin haberse pagado se lleva su cobro: nunca se
      // pudo usar, así que cobrarlo sería cobrar dos planes a quien cambió
      // de idea —"mejor diez días que cinco"— antes de transferir. Queda
      // reembolsado en cero y no borrado, como toda anulación.
      const sinPagar = new Set(
        cerrados.filter((p) => p.porConfirmar).map((p) => p.id),
      );
      if (sinPagar.size > 0) {
        const pagos = await repo.pagos.porCliente(perro.clienteId);
        for (const pago of pagos) {
          if (
            pago.concepto === "plan" &&
            pago.estado === "pendiente" &&
            pago.referenciaId &&
            sinPagar.has(pago.referenciaId)
          ) {
            await repo.pagos.actualizar(pago.id, { estado: "reembolsado", monto: 0 });
          }
        }
      }

      const { id: _descartado, ...sinId } = plan;
      void _descartado;
      const guardado = await repo.planes.crear(sinId);

      // Pendiente: no hay pasarela. El dueño transfiere y Administración lo
      // marca pagado, igual que el abono del hotel y el día suelto.
      const pago = await repo.pagos.crear({
        clienteId: perro.clienteId,
        concepto: "plan",
        referenciaId: guardado.id,
        monto: guardado.precio,
        estado: "pendiente",
        emitidoEn: ahora,
      });

      return { plan: guardado, pago };
    },

    async cancelarDiaDePrueba(estadiaId, ahora) {
      const estadia = await esperada(estadiaId, "cancelar");
      exigirDiaDePrueba(estadia);

      const politica = politicaDeCancelacion(estadia.inicioProgramado, ahora);
      const cancelada = await repo.estadiasJardin.actualizar(estadiaId, {
        estado: "cancelada",
      });

      const cobro = cobroDelDiaDePrueba(await repo.pagos.listar(), estadiaId);
      let aDevolver = 0;

      if (cobro?.estado === "pendiente" || cobro?.estado === "vencido") {
        // No alcanzó a pagar: anularlo ES la devolución. En cero se marca
        // reembolsado en vez de borrarse: un cobro que desaparece no deja
        // rastro de que existió, y la cobranza del mes tiene que poder
        // explicarse.
        await repo.pagos.actualizar(
          cobro.id,
          politica.costo > 0
            ? {
                monto: politica.costo,
                estado: "pendiente",
                pagadoEn: undefined,
                venceEn: fechaISO(ahora),
              }
            : {
                monto: 0,
                estado: "reembolsado",
                pagadoEn: undefined,
                venceEn: undefined,
              },
        );
      } else if (cobro?.estado === "pagado") {
        // Ya pagó: la plata está en la casa y lo que corresponda vuelve.
        // Reembolsado CONSERVANDO el monto, que es lo que se le debe y lo que
        // aparece en "Por devolver".
        aDevolver = aDevolverAlCancelar(politica, cobro.monto);
        if (aDevolver > 0 && politica.costo === 0) {
          await repo.pagos.actualizar(cobro.id, {
            estado: "reembolsado",
            venceEn: undefined,
          });
        } else if (aDevolver > 0) {
          // Tarde: la casa se queda con el cargo y devuelve el resto. Se
          // reparte en vez de sumar un cobro de devolución, porque el
          // tablero suma montos: lo que entró tiene que seguir sumando lo
          // mismo que entró.
          await repo.pagos.actualizar(cobro.id, { monto: politica.costo });
          await repo.pagos.crear({
            clienteId: cobro.clienteId,
            concepto: "dia_de_prueba",
            referenciaId: estadiaId,
            monto: aDevolver,
            estado: "reembolsado",
            metodo: cobro.metodo,
            emitidoEn: cobro.emitidoEn,
            pagadoEn: cobro.pagadoEn,
          });
        }
      }

      await repo.perros.actualizar(estadia.perroId, {
        diaDePrueba: { estado: "pendiente" },
      });

      return { estadia: cancelada, politica, aDevolver };
    },

    async reprogramarDiaDePrueba(estadiaId, nuevo, ahora) {
      const estadia = await esperada(estadiaId, "cambiar");
      exigirDiaDePrueba(estadia);

      if (
        ms(nuevo.fin) <= ms(nuevo.inicio) ||
        ms(nuevo.inicio) <= ms(ahora) ||
        fechaISO(nuevo.inicio) !== nuevo.fecha
      ) {
        throw new ErrorRepositorio("Esa hora no sirve para el día de prueba.");
      }

      // El aviso se mide contra el día que se deja: lo que se pierde es el
      // cupo de ESE día, no el del nuevo.
      const politica = politicaDeCancelacion(estadia.inicioProgramado, ahora);

      const movida = await repo.estadiasJardin.actualizar(estadiaId, {
        fecha: nuevo.fecha,
        inicioProgramado: nuevo.inicio,
        finProgramado: nuevo.fin,
      });

      const cargo = politica.sinCosto
        ? null
        : await repo.pagos.crear({
            clienteId: estadia.clienteId,
            concepto: "dia_de_prueba",
            referenciaId: estadiaId,
            monto: politica.costo,
            estado: "pendiente",
            emitidoEn: ahora,
            venceEn: nuevo.fecha,
          });

      await repo.perros.actualizar(estadia.perroId, {
        diaDePrueba: { estado: "agendado", fecha: nuevo.fecha },
      });

      return { estadia: movida, politica, cargo };
    },

    async cancelarDiaDeJardin(estadiaId, ahora) {
      const estadia = await esperada(estadiaId, "cancelar");
      // El día de prueba tiene su propia regla (el cargo tardío) y deja al
      // perro en la fila. Cancelarlo por acá se saltaría las dos cosas.
      if (estadia.origen === "dia_de_prueba") {
        throw new ErrorRepositorio(
          "El día de prueba se cancela desde su propia pantalla.",
        );
      }

      const devolucion = calcularDevolucionJardin(estadia.inicioProgramado, ahora);
      const cancelada = await repo.estadiasJardin.actualizar(estadiaId, {
        estado: "cancelada",
      });

      // Fuera de plazo el día se pierde: el cobro queda como estaba y el día
      // del pack queda consumido. Devolverlo sería no tener política.
      if (!devolucion.devuelve) {
        return { estadia: cancelada, devolucion, aDevolver: 0, planDevuelto: null };
      }

      // Los dos casos no son el mismo, y confundirlos sería prometer una
      // transferencia que nunca va a llegar:
      //
      //   · Si el cobro estaba PENDIENTE, anularlo ya es la devolución. No hay
      //     plata que mover: se marca reembolsado en cero.
      //   · Si el cliente ALCANZÓ a pagar, la plata está en la casa y hay que
      //     devolverla. Se marca reembolsado conservando el monto, que es
      //     justamente lo que se le debe, y queda esperando la transferencia.
      //
      // En ninguno de los dos se borra: un cobro que desaparece no deja rastro
      // de que existió, y la cobranza del mes tiene que poder explicarse.
      let aDevolver = 0;
      for (const pago of await repo.pagos.listar()) {
        if (pago.referenciaId !== estadiaId) continue;

        if (pago.estado === "pendiente") {
          await repo.pagos.actualizar(pago.id, {
            monto: 0,
            estado: "reembolsado",
            pagadoEn: undefined,
            venceEn: undefined,
          });
        } else if (pago.estado === "pagado") {
          aDevolver += pago.monto;
          await repo.pagos.actualizar(pago.id, {
            estado: "reembolsado",
            venceEn: undefined,
          });
        }
      }

      // Si el día venía de un pack, vuelve al saldo: se descontó al agendar.
      let planDevuelto: PlanComprado | null = null;
      if (estadia.planId) {
        const plan = await repo.planes.obtener(estadia.planId);
        if (plan) {
          planDevuelto = await repo.planes.actualizar(plan.id, {
            diasUsados: Math.max(0, plan.diasUsados - 1),
          });
        }
      }

      return { estadia: cancelada, devolucion, aDevolver, planDevuelto };
    },

    // Las tres de abajo son la gemela de
    // `20261106120000_lo_que_el_dueno_no_se_salta.sql`. Allá existen porque
    // el dueño ya no inserta ni días, ni reservas, ni cobros ni órdenes:
    // el precio lo pone la base y lo compara con lo que vio. Acá se
    // recalcula con la misma regla y se compara igual, para que un test
    // que pasa en el prototipo no esconda un "no calza" en la nube.
    //
    // La admisión, el cupo y los duplicados los revisa la capa de servicios
    // antes de llamar (en la nube lo repite el disparador
    // `lo_que_cuida_la_casa`).

    async agendarDiaSuelto(perroId, horario, cotizacion, ahora) {
      const perro = await repo.perros.obtener(perroId);
      if (!perro) throw new ErrorRepositorio("No existe ese perro.");
      if (fechaISO(horario.inicio) !== horario.fecha) {
        throw new ErrorRepositorio("La hora no cae en ese día.");
      }

      const delDia = await repo.estadiasJardin.porFecha(horario.fecha);
      const esperado = calcularPrecioJardin({
        inicio: horario.inicio,
        fin: horario.fin,
        origen: "dia_suelto",
        indicePerro: indiceDeSegundoPerro(delDia, perro.clienteId, perro.id),
      });
      if (cotizacion.total !== esperado.total) {
        throw new ErrorRepositorio("El precio del día no calza.");
      }

      const estadia = await repo.estadiasJardin.crear({
        clienteId: perro.clienteId,
        perroId: perro.id,
        fecha: horario.fecha,
        inicioProgramado: horario.inicio,
        finProgramado: horario.fin,
        origen: "dia_suelto",
        estado: "esperada",
        cotizacion,
        creadaEn: ahora,
      });

      const pago = await repo.pagos.crear({
        clienteId: perro.clienteId,
        concepto: "dia_suelto",
        referenciaId: estadia.id,
        monto: esperado.total,
        estado: "pendiente",
        emitidoEn: ahora,
      });

      return { estadia, pago };
    },

    async reservarHotel(perroId, pedido, cotizacion, ahora) {
      const perro = await repo.perros.obtener(perroId);
      if (!perro) throw new ErrorRepositorio("No existe ese perro.");
      if (pedido.paseosContratados < 0 || pedido.paseosCortosContratados < 0) {
        throw new ErrorRepositorio("Los paseos no pueden ser negativos.");
      }

      const desde = fechaISO(pedido.inicio);
      const delDia = await repo.estadiasJardin.porFecha(desde);
      const esperado = calcularPrecioHotel({
        inicio: pedido.inicio,
        fin: pedido.fin,
        paseosContratados: pedido.paseosContratados,
        paseosCortosContratados: pedido.paseosCortosContratados,
        indicePerro: indiceDeSegundoPerro(delDia, perro.clienteId, perro.id),
      });
      if (
        cotizacion.total !== esperado.total ||
        cotizacion.abono !== esperado.abono
      ) {
        throw new ErrorRepositorio("El precio del hotel no calza.");
      }

      const reserva = await repo.reservasHotel.crear({
        clienteId: perro.clienteId,
        perroId: perro.id,
        inicioProgramado: pedido.inicio,
        finProgramado: pedido.fin,
        paseosContratados: pedido.paseosContratados,
        paseosCortosContratados: pedido.paseosCortosContratados,
        estado: "pendiente",
        cotizacion,
        abonoPagado: false,
        creadaEn: ahora,
      });

      const pago = await repo.pagos.crear({
        clienteId: perro.clienteId,
        concepto: "abono_hotel",
        referenciaId: reserva.id,
        monto: esperado.abono ?? 0,
        estado: "pendiente",
        emitidoEn: ahora,
        venceEn: desde,
      });

      return { reserva, pago };
    },

    async comprarEnTienda(clienteId, items, ahora) {
      const sinPagar = (await repo.ordenes.porCliente(clienteId)).filter(
        (o) => o.estado === "pendiente",
      );
      if (sinPagar.length >= NEGOCIO.tienda.ordenesSinPagarMaximas) {
        throw new ErrorRepositorio(
          "Tienes compras pendientes de pago: escríbenos y las ordenamos.",
        );
      }

      const productos = await repo.productos.listar();
      const ajustados: string[] = [];
      const lineas: ItemOrden[] = [];

      for (const item of items) {
        const producto = productos.find((p) => p.id === item.productoId);
        if (!producto || !producto.activo || producto.stock === 0) {
          if (producto) ajustados.push(`${producto.nombre} quedó sin stock.`);
          continue;
        }
        const cantidad = Math.min(Math.max(0, item.cantidad), producto.stock);
        if (cantidad === 0) continue;
        if (cantidad < item.cantidad) {
          ajustados.push(
            `De ${producto.nombre} quedaban ${producto.stock}: se cobraron esos.`,
          );
        }
        await repo.productos.ajustarStock(producto.id, -cantidad);
        lineas.push({
          productoId: producto.id,
          nombre: producto.nombre,
          cantidad,
          precioUnitario: producto.precio,
        });
      }

      if (lineas.length === 0) {
        throw new ErrorRepositorio("Ninguno de los productos tiene stock.");
      }

      const total = lineas.reduce((s, l) => s + l.precioUnitario * l.cantidad, 0);
      const orden = await repo.ordenes.crear({
        clienteId,
        items: lineas,
        total,
        estado: "pendiente",
        creadaEn: ahora,
      });
      const pago = await repo.pagos.crear({
        clienteId,
        concepto: "tienda",
        referenciaId: orden.id,
        monto: total,
        estado: "pendiente",
        emitidoEn: ahora,
      });

      return { orden, pago, ajustados };
    },
  };
}
