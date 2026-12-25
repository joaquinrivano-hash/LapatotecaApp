import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NEGOCIO } from "@/lib/config/negocio";
import { PRECIOS } from "@/lib/config/precios";
import type { DatosPatoteca } from "@/lib/data/seed";
import { crearAlmacenMemoria } from "@/lib/repo/almacen";
import { CLAVE_ALMACEN, crearRepositorioLocal } from "@/lib/repo/local";
import type { RepositorioPatoteca } from "@/lib/repo/tipos";
import { instanteEnHora } from "@/lib/utils/fecha";
import type { EstadiaJardin } from "@/lib/types";
import {
  agendarDiaDePrueba,
  cancelarDiaDePrueba,
  cotizarDiaDePrueba,
  crearCuenta,
  diaDePruebaAgendado,
  disponibilidadDeUnDia,
  loPagadoPorElDiaDePrueba,
  reprogramarDiaDePrueba,
  RegistroRechazado,
} from "./registro";
import { devolucionesPorTransferir } from "./cobros-pendientes";
import { cancelarDiaDeJardin, ReservaRechazada } from "./reservas";

const LUNES = "2026-06-15";
const MARTES = "2026-06-16";
/** Un instante del día anterior, para agendar "con tiempo". */
const DOMINGO = "2026-06-14T12:00:00.000Z";
const en = (hora: string, dia = LUNES) => instanteEnHora(dia, hora);

const CUENTA = {
  nombre: "Camila",
  apellido: "Rojas",
  email: "camila@correo.cl",
  telefono: "9 8765 4321",
  comuna: "Providencia",
};

const PERRO = {
  nombre: "Trufa",
  raza: "Quiltro",
  pesoKg: 11.5,
  sexo: "hembra" as const,
  esterilizado: true,
  // Los campos que Administración exige por defecto: sin ellos crearCuenta
  // rechaza la ficha, que es justamente lo que queremos que haga.
  fechaNacimiento: "2022-03-10",
  fotoUrl: "data:image/jpeg;base64,aG9sYQ==",
  carnetVacunasUrls: ["data:image/jpeg;base64,aG9sYQ=="],
  alimentacion: {
    marca: "Proplan",
    unidad: "taza" as const,
    raciones: [{ cantidad: 1, comidas: ["almuerzo" as const] }],
  },
  vacunas: NEGOCIO.admision.vacunasObligatorias.map((tipo) => ({
    tipo,
    fechaAplicacion: "2026-05-01",
  })),
  desparasitadoHasta: "2027-01-01",
};

let repo: RepositorioPatoteca;

function montar(datos: Partial<DatosPatoteca> = {}) {
  const almacen = crearAlmacenMemoria();
  almacen.escribir(CLAVE_ALMACEN, {
    hoy: LUNES,
    clientes: [],
    perros: [],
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

beforeEach(() => montar());

describe("crearCuenta", () => {
  it("deja al cliente con su perro y el día de prueba pendiente", async () => {
    const { cliente, perro } = await crearCuenta(
      repo,
      { cuenta: CUENTA, perro: PERRO },
      en("10:00"),
    );

    expect(cliente.nombre).toBe("Camila");
    expect(perro.clienteId).toBe(cliente.id);
    expect(perro.diaDePrueba.estado).toBe("pendiente");
    expect(perro.vacunas).toHaveLength(
      NEGOCIO.admision.vacunasObligatorias.length,
    );

    expect(await repo.clientes.listar()).toHaveLength(1);
    expect(await repo.perros.porCliente(cliente.id)).toHaveLength(1);
  });

  it("guarda el teléfono en E.164, que es lo que pide WhatsApp", async () => {
    const { cliente } = await crearCuenta(repo, {
      cuenta: { ...CUENTA, telefono: "9 8765 4321" },
      perro: PERRO,
    });
    expect(cliente.telefono).toBe("+56987654321");
  });

  it("no crea nada si el perro no cumple los requisitos de entrada", async () => {
    await expect(
      crearCuenta(
        repo,
        {
          cuenta: CUENTA,
          perro: {
            ...PERRO,
            sexo: "macho",
            esterilizado: false,
            fechaNacimiento: "2024-01-01",
          },
        },
        DOMINGO,
      ),
    ).rejects.toThrow(RegistroRechazado);

    expect(await repo.clientes.listar()).toHaveLength(0);
    expect(await repo.perros.listar()).toHaveLength(0);
  });

  // Hasta el 25-12-2026 la cuenta se creaba igual y Administración podía
  // habilitar al perro. La dueña definió que no hay excepción.
  it("con sobrepeso no crea la cuenta, y no queda nada a medias", async () => {
    await expect(
      crearCuenta(
        repo,
        {
          cuenta: CUENTA,
          perro: { ...PERRO, pesoKg: NEGOCIO.admision.pesoMaximoKg + 5 },
        },
        DOMINGO,
      ),
    ).rejects.toThrow(RegistroRechazado);

    expect(await repo.clientes.listar()).toHaveLength(0);
    expect(await repo.perros.listar()).toHaveLength(0);
    expect(await repo.notificaciones.listar()).toEqual([]);
  });

  it("con los 20 kg justos sí", async () => {
    const { perro } = await crearCuenta(
      repo,
      {
        cuenta: CUENTA,
        perro: { ...PERRO, pesoKg: NEGOCIO.admision.pesoMaximoKg },
      },
      DOMINGO,
    );
    expect(perro.pesoKg).toBe(NEGOCIO.admision.pesoMaximoKg);
  });

  // No se puede inscribir con sobrepeso, pero la ficha de un perro que ya
  // es de la casa puede subir: no hay botón que lo habilite.
  it("un perro que sube de peso después deja de poder agendar", async () => {
    const { perro } = await crearCuenta(
      repo,
      { cuenta: CUENTA, perro: PERRO },
      DOMINGO,
    );
    await repo.perros.actualizar(perro.id, {
      pesoKg: NEGOCIO.admision.pesoMaximoKg + 5,
    });

    const cotizado = await cotizarDiaDePrueba(repo, perro.id, LUNES, 9 * 60, DOMINGO);
    expect(cotizado.sePuede).toBe(false);
    expect(cotizado.admision.bloqueos[0].motivo).toBe("peso");
  });

  it("una cuenta sin sobrepeso no deja avisos", async () => {
    await crearCuenta(repo, { cuenta: CUENTA, perro: PERRO }, DOMINGO);
    expect(await repo.notificaciones.listar()).toEqual([]);
  });

  it("no deja crear la cuenta de un macho sin castrar", async () => {
    await expect(
      crearCuenta(repo, {
        cuenta: CUENTA,
        perro: {
          ...PERRO,
          sexo: "macho",
          esterilizado: false,
          fechaNacimiento: "2024-01-01",
        },
      }, DOMINGO),
    ).rejects.toThrow(RegistroRechazado);
  });

  // Hasta el 25-12-2026 al cachorro de menos de 7 meses no se le exigía.
  it("ni la de un cachorro: no hay excepción por edad", async () => {
    await expect(
      crearCuenta(repo, {
        cuenta: CUENTA,
        perro: {
          ...PERRO,
          sexo: "macho",
          esterilizado: false,
          // Cuatro meses antes del lunes del test.
          fechaNacimiento: "2026-02-15",
        },
      }, DOMINGO),
    ).rejects.toThrow(RegistroRechazado);

    expect(await repo.clientes.listar()).toHaveLength(0);
  });

  it("calcula el vencimiento de cada vacuna con la duración configurada", async () => {
    const { perro } = await crearCuenta(repo, { cuenta: CUENTA, perro: PERRO });
    const octuple = perro.vacunas.find((v) => v.tipo === "octuple")!;

    expect(octuple.fechaAplicacion).toBe("2026-05-01");
    expect(octuple.fechaVencimiento).toBe("2027-05-01");
  });
});

describe("día de prueba", () => {
  const A_LAS_9 = 9 * 60;

  it("se agenda como media jornada desde la hora elegida", async () => {
    const { perro } = await crearCuenta(repo, { cuenta: CUENTA, perro: PERRO });

    const { estadia, perro: actualizado } = await agendarDiaDePrueba(repo, perro.id, LUNES, A_LAS_9, DOMINGO);

    expect(estadia.origen).toBe("dia_de_prueba");
    expect(estadia.estado).toBe("esperada");
    expect(estadia.inicioProgramado).toBe(en("9:00"));
    expect(estadia.finProgramado).toBe(
      en(`${9 + NEGOCIO.diaDePrueba.horasDeEstadia}:00`),
    );
    expect(actualizado.diaDePrueba).toEqual({
      estado: "agendado",
      fecha: LUNES,
    });
  });

  it("cobra al agendar, y el cobro nace pendiente", async () => {
    const { cliente, perro } = await crearCuenta(repo, {
      cuenta: CUENTA,
      perro: PERRO,
    });
    const { pago } = await agendarDiaDePrueba(repo, perro.id, LUNES, A_LAS_9, DOMINGO);

    expect(pago.monto).toBe(PRECIOS.diaDePrueba);
    expect(pago.estado).toBe("pendiente");
    expect(pago.concepto).toBe("dia_de_prueba");
    expect(await repo.pagos.porCliente(cliente.id)).toHaveLength(1);
  });

  it("no lo pide a sí mismo: un perro sin día de prueba igual puede tomarlo", async () => {
    const { perro } = await crearCuenta(repo, { cuenta: CUENTA, perro: PERRO });
    const previa = await cotizarDiaDePrueba(repo, perro.id, LUNES, A_LAS_9);

    expect(previa.admision.admitido).toBe(true);
    expect(previa.sePuede).toBe(true);
  });

  it("no deja tomarlo dos veces", async () => {
    const { perro } = await crearCuenta(repo, { cuenta: CUENTA, perro: PERRO });
    await agendarDiaDePrueba(repo, perro.id, LUNES, A_LAS_9, DOMINGO);

    await expect(
      agendarDiaDePrueba(repo, perro.id, LUNES, A_LAS_9, DOMINGO),
    ).rejects.toThrow(RegistroRechazado);
  });

  it("respeta el tope de cupos de la casa", async () => {
    montar({ estadiasJardin: llenarJardin(NEGOCIO.capacidad.maximoSimultaneo) });
    const { perro } = await crearCuenta(repo, { cuenta: CUENTA, perro: PERRO });

    const dia = await disponibilidadDeUnDia(repo, perro.id, LUNES, DOMINGO);
    expect(dia.libres).toBe(0);

    await expect(
      agendarDiaDePrueba(repo, perro.id, LUNES, A_LAS_9, DOMINGO),
    ).rejects.toMatchObject({
      motivos: ["La casa está llena a esa hora, elige otra hora."],
    });
  });

  it("no deja dos días de prueba en el mismo bloque", async () => {
    const primero = await crearCuenta(repo, { cuenta: CUENTA, perro: PERRO });
    await agendarDiaDePrueba(repo, primero.perro.id, LUNES, A_LAS_9, DOMINGO);

    const segundo = await crearCuenta(repo, {
      cuenta: { ...CUENTA, email: "otro@ejemplo.cl" },
      perro: { ...PERRO, nombre: "Mora" },
    });

    const dia = await disponibilidadDeUnDia(
      repo,
      segundo.perro.id,
      LUNES,
      DOMINGO,
    );
    expect(dia.bloques.find((b) => b.minutoDelDia === A_LAS_9)?.motivo).toBe(
      "tomado",
    );

    // Media hora después sí se puede.
    await expect(
      agendarDiaDePrueba(repo, segundo.perro.id, LUNES, A_LAS_9 + 30, DOMINGO),
    ).resolves.toBeTruthy();
  });
});

describe("cambiar o cancelar el día de prueba", () => {
  const A_LAS_9 = 9 * 60;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Dos días antes: aviso de sobra. */
  const CON_TIEMPO = DOMINGO;
  /** La misma mañana: menos de 24 horas. */
  const ENCIMA = en("6:00");

  async function conDiaAgendado() {
    const { cliente, perro } = await crearCuenta(repo, {
      cuenta: CUENTA,
      perro: PERRO,
    });
    await agendarDiaDePrueba(repo, perro.id, LUNES, A_LAS_9, CON_TIEMPO);
    return { cliente, perro };
  }

  it("con 24 horas o más, cancelar no cuesta nada y anula el cobro", async () => {
    const { cliente, perro } = await conDiaAgendado();

    const { politica } = await cancelarDiaDePrueba(repo, perro.id, CON_TIEMPO);

    expect(politica.sinCosto).toBe(true);
    expect(politica.costo).toBe(0);

    const pagos = await repo.pagos.porCliente(cliente.id);
    expect(pagos[0].estado).toBe("reembolsado");
    expect(pagos[0].monto).toBe(0);
  });

  it("con menos de 24 horas se cobra la cancelación tardía", async () => {
    const { cliente, perro } = await conDiaAgendado();

    const { politica } = await cancelarDiaDePrueba(repo, perro.id, ENCIMA);

    expect(politica.sinCosto).toBe(false);
    expect(politica.costo).toBe(PRECIOS.cancelacionTardiaDiaDePrueba);

    const pagos = await repo.pagos.porCliente(cliente.id);
    expect(pagos[0].monto).toBe(PRECIOS.cancelacionTardiaDiaDePrueba);
    expect(pagos[0].estado).toBe("pendiente");
  });

  it("cancelar devuelve al perro a la fila: puede volver a agendar", async () => {
    const { perro } = await conDiaAgendado();
    await cancelarDiaDePrueba(repo, perro.id, CON_TIEMPO);

    expect((await repo.perros.obtener(perro.id))!.diaDePrueba.estado).toBe(
      "pendiente",
    );
    await expect(
      agendarDiaDePrueba(repo, perro.id, MARTES, A_LAS_9, CON_TIEMPO),
    ).resolves.toBeTruthy();
  });

  it("y libera el bloque para otro perrito", async () => {
    const { perro } = await conDiaAgendado();
    await cancelarDiaDePrueba(repo, perro.id, CON_TIEMPO);

    const otro = await crearCuenta(repo, {
      cuenta: { ...CUENTA, email: "otro@ejemplo.cl" },
      perro: { ...PERRO, nombre: "Mora" },
    });
    const dia = await disponibilidadDeUnDia(
      repo,
      otro.perro.id,
      LUNES,
      CON_TIEMPO,
    );

    expect(dia.bloques.find((b) => b.minutoDelDia === A_LAS_9)?.disponible).toBe(
      true,
    );
  });

  it("reprogramar con tiempo mueve la hora sin cobrar de más", async () => {
    const { cliente, perro } = await conDiaAgendado();

    const { estadia, politica } = await reprogramarDiaDePrueba(
      repo,
      perro.id,
      MARTES,
      11 * 60,
      CON_TIEMPO,
    );

    expect(politica.sinCosto).toBe(true);
    expect(estadia.fecha).toBe(MARTES);
    expect(await repo.pagos.porCliente(cliente.id)).toHaveLength(1);
  });

  it("reprogramar encima de la hora suma el cargo por el cambio", async () => {
    const { cliente, perro } = await conDiaAgendado();

    await reprogramarDiaDePrueba(repo, perro.id, MARTES, 11 * 60, ENCIMA);

    const pagos = await repo.pagos.porCliente(cliente.id);
    expect(pagos).toHaveLength(2);
    expect(pagos[1].monto).toBe(PRECIOS.cancelacionTardiaDiaDePrueba);
  });

  it("no deja mover el día a una hora ocupada", async () => {
    const { perro } = await conDiaAgendado();
    const otro = await crearCuenta(repo, {
      cuenta: { ...CUENTA, email: "otro@ejemplo.cl" },
      perro: { ...PERRO, nombre: "Mora" },
    });
    await agendarDiaDePrueba(repo, otro.perro.id, MARTES, 11 * 60, CON_TIEMPO);

    await expect(
      reprogramarDiaDePrueba(repo, perro.id, MARTES, 11 * 60, CON_TIEMPO),
    ).rejects.toThrow(RegistroRechazado);
  });

  it("moverlo encima de la hora y cancelar después a tiempo deja el cargo por cobrar", async () => {
    const { cliente, perro } = await conDiaAgendado();

    // Lo mueve la misma mañana: se suma el cargo.
    await reprogramarDiaDePrueba(repo, perro.id, MARTES, 11 * 60, ENCIMA);
    // Y lo cancela con más de 24 horas para el día nuevo: el cobro del día se
    // anula, pero el aviso tardío de la mañana ya se cobró.
    const { politica } = await cancelarDiaDePrueba(repo, perro.id, en("7:00"));

    expect(politica.sinCosto).toBe(true);
    const pagos = (await repo.pagos.porCliente(cliente.id)).sort((a, b) =>
      a.emitidoEn.localeCompare(b.emitidoEn),
    );
    expect(pagos.map((p) => [p.estado, p.monto])).toEqual([
      ["reembolsado", 0],
      ["pendiente", PRECIOS.cancelacionTardiaDiaDePrueba],
    ]);
  });

  it("cancelar le avisa a Administración cuándo avisó y en qué quedó el cobro", async () => {
    const { perro } = await conDiaAgendado();

    await cancelarDiaDePrueba(repo, perro.id, CON_TIEMPO);

    const [aviso] = await repo.notificaciones.sinLeer();
    expect(aviso.titulo).toBe("Camila Rojas canceló el día de prueba de Trufa");
    expect(aviso.perroId).toBe(perro.id);
    // El día y la anticipación son hechos, no cambios: van sin `antes`.
    expect(aviso.cambios).toEqual([
      { campo: "Día", despues: "15-06-2026 a las 09:00" },
      { campo: "Aviso", despues: "25 h antes" },
      { campo: "Cobro", despues: "anulado, avisó a tiempo" },
    ]);
  });

  it("cancelar encima de la hora dice cuánto queda por cobrar", async () => {
    const { perro } = await conDiaAgendado();

    await cancelarDiaDePrueba(repo, perro.id, ENCIMA);

    const [aviso] = await repo.notificaciones.sinLeer();
    expect(aviso.cambios.find((c) => c.campo === "Cobro")?.despues).toBe(
      "queda en $5.000 por cancelar tarde",
    );
  });

  it("moverlo le avisa con el día de antes y el de después", async () => {
    const { perro } = await conDiaAgendado();

    await reprogramarDiaDePrueba(repo, perro.id, MARTES, 11 * 60, ENCIMA);

    const [aviso] = await repo.notificaciones.sinLeer();
    expect(aviso.titulo).toBe("Camila Rojas cambió el día de prueba de Trufa");
    expect(aviso.cambios).toEqual([
      {
        campo: "Día",
        antes: "15-06-2026 a las 09:00",
        despues: "16-06-2026 a las 11:00",
      },
      { campo: "Aviso", despues: "3 h antes" },
      { campo: "Cobro", despues: "se suma un cargo de $5.000 por cambiarlo tarde" },
    ]);
  });

  it("si el aviso no sale, la cancelación queda hecha igual", async () => {
    const { cliente, perro } = await conDiaAgendado();
    vi.spyOn(repo.notificaciones, "crear").mockRejectedValue(new Error("sin red"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      cancelarDiaDePrueba(repo, perro.id, CON_TIEMPO),
    ).resolves.toBeTruthy();

    expect((await repo.perros.obtener(perro.id))!.diaDePrueba.estado).toBe(
      "pendiente",
    );
    const [pago] = await repo.pagos.porCliente(cliente.id);
    expect(pago.estado).toBe("reembolsado");
  });

  describe("si ya lo había pagado", () => {
    const BANCO = {
      titular: "Camila Rojas",
      rut: "12.345.678-5",
      banco: "Banco Estado",
      tipoDeCuenta: "Cuenta RUT",
      numero: "12345678",
    };

    async function pagarElDia(clienteId: string) {
      const [pago] = await repo.pagos.porCliente(clienteId);
      await repo.pagos.actualizar(pago.id, {
        estado: "pagado",
        pagadoEn: CON_TIEMPO,
        metodo: "transferencia",
      });
    }

    async function conDiaPagado() {
      const agendado = await conDiaAgendado();
      await pagarElDia(agendado.cliente.id);
      return agendado;
    }

    it("lo pagado es el cobro del día, y solo si está pagado", async () => {
      const { cliente, perro } = await conDiaAgendado();
      const dia = await diaDePruebaAgendado(repo, perro.id);
      expect(await loPagadoPorElDiaDePrueba(repo, dia!.id)).toBe(0);

      await pagarElDia(cliente.id);
      expect(await loPagadoPorElDiaDePrueba(repo, dia!.id)).toBe(
        PRECIOS.diaDePrueba,
      );
    });

    it("a tiempo, queda entero por devolver y aparece en Por devolver", async () => {
      const { cliente, perro } = await conDiaPagado();

      const { aDevolver } = await cancelarDiaDePrueba(
        repo,
        perro.id,
        CON_TIEMPO,
        BANCO,
      );

      expect(aDevolver).toBe(PRECIOS.diaDePrueba);
      const [pago] = await repo.pagos.porCliente(cliente.id);
      // Reembolsado CONSERVANDO el monto: es lo que se le debe.
      expect([pago.estado, pago.monto]).toEqual([
        "reembolsado",
        PRECIOS.diaDePrueba,
      ]);

      const porDevolver = await devolucionesPorTransferir(repo);
      expect(porDevolver.map((d) => [d.cliente.id, d.pago.monto])).toEqual([
        [cliente.id, PRECIOS.diaDePrueba],
      ]);
      // La cuenta queda en la ficha, a la vista de quien transfiere.
      expect(porDevolver[0].cuenta).toEqual(BANCO);
    });

    it("tarde, la casa se queda con el cargo y devuelve el resto", async () => {
      const { cliente, perro } = await conDiaPagado();

      const { aDevolver } = await cancelarDiaDePrueba(
        repo,
        perro.id,
        ENCIMA,
        BANCO,
      );

      const resto = PRECIOS.diaDePrueba - PRECIOS.cancelacionTardiaDiaDePrueba;
      expect(aDevolver).toBe(resto);
      const pagos = await repo.pagos.porCliente(cliente.id);
      expect(
        pagos.map((p) => [p.estado, p.monto]).sort(),
      ).toEqual(
        [
          ["pagado", PRECIOS.cancelacionTardiaDiaDePrueba],
          ["reembolsado", resto],
        ].sort(),
      );
      // Se reparte, no se suma: lo que entró sigue sumando lo que entró, y el
      // tablero no ve un ingreso nuevo.
      expect(pagos.reduce((s, p) => s + p.monto, 0)).toBe(PRECIOS.diaDePrueba);
      expect(
        (await devolucionesPorTransferir(repo)).map((d) => d.pago.monto),
      ).toEqual([resto]);
    });

    it("el aviso dice cuánto hay que devolverle", async () => {
      const { perro } = await conDiaPagado();

      await cancelarDiaDePrueba(repo, perro.id, CON_TIEMPO, BANCO);

      const [aviso] = await repo.notificaciones.sinLeer();
      expect(aviso.cambios.find((c) => c.campo === "Cobro")?.despues).toBe(
        "hay que devolverle $10.000, avisó a tiempo",
      );
    });

    it("si no alcanzó a pagar, no guarda una cuenta que no se va a usar", async () => {
      const { cliente, perro } = await conDiaAgendado();

      const { aDevolver } = await cancelarDiaDePrueba(
        repo,
        perro.id,
        CON_TIEMPO,
        BANCO,
      );

      expect(aDevolver).toBe(0);
      expect((await repo.clientes.obtener(cliente.id))!.datosBancarios).toBe(
        undefined,
      );
      expect(await devolucionesPorTransferir(repo)).toEqual([]);
    });
  });

  it("un perro que ya llegó no se cancela: eso es un retiro", async () => {
    const { perro } = await conDiaAgendado();
    const dia = await diaDePruebaAgendado(repo, perro.id);
    await repo.estadiasJardin.actualizar(dia!.id, { estado: "presente" });

    await expect(
      cancelarDiaDePrueba(repo, perro.id, en("10:00")),
    ).rejects.toThrow(RegistroRechazado);
  });

  it("no se cancela por la puerta del día de jardín", async () => {
    const { perro } = await conDiaAgendado();
    const dia = await diaDePruebaAgendado(repo, perro.id);

    await expect(
      cancelarDiaDeJardin(repo, dia!.id, CON_TIEMPO),
    ).rejects.toThrow(ReservaRechazada);
    expect((await repo.estadiasJardin.obtener(dia!.id))!.estado).toBe(
      "esperada",
    );
  });

  it("sin día agendado, cancelar avisa en vez de reventar", async () => {
    const { perro } = await crearCuenta(repo, { cuenta: CUENTA, perro: PERRO });

    await expect(cancelarDiaDePrueba(repo, perro.id)).rejects.toThrow(
      RegistroRechazado,
    );
  });
});
