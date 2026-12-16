import { describe, expect, it } from "vitest";
import { NEGOCIO } from "@/lib/config/negocio";
import { generarSeedDeCasos } from "@/lib/data/seed-casos";
import { crearAlmacenMemoria, crearRepositorioLocal } from "@/lib/repo";
import { evaluarAdmision } from "@/lib/rules/admision";
import {
  calcularOcupacionDia,
  ocupantesDeEstadias,
  ocupantesDeReservas,
} from "@/lib/rules/capacidad";
import { planPorConfirmar, planVigente } from "@/lib/rules/planes";
import {
  devolucionesPorTransferir,
  diasPorCobrar,
  recargosPorDecidir,
  saldosPorEmitir,
  serviciosPorConfirmar,
} from "@/lib/servicios/cobros-pendientes";
import { cargarComidasDelDia } from "@/lib/servicios/comidas";
import { cumpleanosDeHoy } from "@/lib/servicios/cumpleanos";
import {
  diasDePruebaPorEvaluar,
  diasDePruebaQueVienen,
  inscritosSinDiaDePrueba,
  reciénAprobados,
} from "@/lib/servicios/evaluacion";
import {
  cargarTareasDelDia,
  cargarTareasSugeridas,
} from "@/lib/servicios/tareas-diarias";
import { miTurnoDeHoy, semanaDeTurnos } from "@/lib/servicios/turnos";
import { idDeStaff } from "@/lib/data/catalogos";
import { rangoFechas, sumarDias } from "@/lib/utils/fecha";
import type { DatosPatoteca } from "@/lib/data/seed";

/** Un jueves cualquiera. */
const HOY = "2026-12-03";

function repoDeCasos(hoy: string) {
  return crearRepositorioLocal({
    almacen: crearAlmacenMemoria(),
    hoy,
    escenario: "casos",
  });
}

const datos = generarSeedDeCasos(HOY);
const perroLlamado = (nombre: string) =>
  datos.perros.find((p) => p.nombre === nombre)!;
const clienteLlamado = (nombre: string) =>
  datos.clientes.find((c) => c.nombre === nombre)!;

describe("el escenario de casos", () => {
  it("son diez clientes, cada uno con la línea de qué probar", () => {
    expect(datos.clientes).toHaveLength(10);
    for (const cliente of datos.clientes) {
      expect(datos.casos?.[cliente.id]?.length ?? 0).toBeGreaterThan(20);
    }
    expect(datos.escenario).toBe("casos");
  });

  it("es determinista", () => {
    expect(JSON.stringify(generarSeedDeCasos(HOY))).toBe(JSON.stringify(datos));
  });

  it("no repite ids y todo apunta a algo que existe", () => {
    const colecciones: (keyof DatosPatoteca)[] = [
      "clientes",
      "perros",
      "reservasHotel",
      "estadiasJardin",
      "planes",
      "suscripciones",
      "servicios",
      "pagos",
      "productos",
      "ordenes",
      "reportes",
      "incidentes",
      "mensajes",
      "notificaciones",
      "turnos",
      "tareasDiarias",
    ];
    for (const nombre of colecciones) {
      const lista = datos[nombre] as { id: string }[];
      expect(new Set(lista.map((x) => x.id)).size, nombre).toBe(lista.length);
    }

    const perros = new Set(datos.perros.map((p) => p.id));
    const clientes = new Set(datos.clientes.map((c) => c.id));
    for (const p of datos.perros) expect(clientes.has(p.clienteId)).toBe(true);
    for (const e of [...datos.estadiasJardin, ...datos.reservasHotel]) {
      expect(perros.has(e.perroId)).toBe(true);
    }
    for (const pago of datos.pagos) {
      expect(clientes.has(pago.clienteId)).toBe(true);
    }
  });

  it("nada de lo agendado se salta la admisión de ese día", () => {
    const porId = new Map(datos.perros.map((p) => [p.id, p]));
    for (const e of datos.estadiasJardin) {
      if (e.origen === "dia_de_prueba" || e.estado === "cancelada") continue;
      const resultado = evaluarAdmision(porId.get(e.perroId)!, { fecha: e.fecha });
      expect(resultado.bloqueos, `${porId.get(e.perroId)!.nombre} el ${e.fecha}`).toEqual([]);
    }
    for (const r of datos.reservasHotel) {
      const fecha = r.inicioProgramado.slice(0, 10);
      const resultado = evaluarAdmision(porId.get(r.perroId)!, { fecha });
      expect(resultado.bloqueos).toEqual([]);
    }
  });

  it("los planes no gastan más días de los que tienen", () => {
    for (const plan of datos.planes) {
      expect(plan.diasUsados).toBeLessThanOrEqual(plan.diasTotales);
    }
  });

  it("los días de prueba respetan la media jornada y uno por bloque", () => {
    const deprueba = datos.estadiasJardin.filter((e) => e.origen === "dia_de_prueba");
    for (const e of deprueba) {
      const horas =
        (Date.parse(e.finProgramado) - Date.parse(e.inicioProgramado)) / 3_600_000;
      expect(horas).toBe(NEGOCIO.diaDePrueba.horasDeEstadia);
    }
    const bloques = deprueba.map((e) => e.inicioProgramado);
    expect(new Set(bloques).size).toBe(bloques.length);
  });
});

describe("cada caso aparece donde se atiende", () => {
  it("el día de prueba, en todas sus etapas", async () => {
    const repo = repoDeCasos(HOY);

    const porEvaluar = await diasDePruebaPorEvaluar(repo, HOY);
    expect(porEvaluar.map((x) => [x.perro.nombre, x.situacion])).toEqual(
      expect.arrayContaining([
        ["Bruno", "vino"],
        ["Nala", "sin_marcar"],
      ]),
    );

    const vienen = await diasDePruebaQueVienen(repo, HOY);
    expect(vienen.map((x) => x.perro.nombre)).toEqual(["Chispa", "Frida", "Pancho"]);
    expect(vienen[0].estadia.estado).toBe("presente");

    const inscritos = await inscritosSinDiaDePrueba(repo, HOY);
    expect(inscritos.map((x) => x.perro.nombre)).toEqual(["Zeus"]);

    expect(
      (await reciénAprobados(repo, clienteLlamado("Martín").id)).map((p) => p.nombre),
    ).toEqual(["Lola"]);
    const pituca = await reciénAprobados(repo, clienteLlamado("Isidora").id);
    expect(pituca.map((p) => p.diaDePrueba.yaEraCliente)).toEqual([true]);
  });

  it("lo que impide agendar, cada uno con su motivo", () => {
    const motivos = (nombre: string) =>
      evaluarAdmision(perroLlamado(nombre), { fecha: HOY }).bloqueos.map((b) => b.motivo);

    expect(motivos("Coco")).toEqual(
      expect.arrayContaining(["vacunas", "desparasitacion"]),
    );
    expect(motivos("Ramón")).toEqual(["esterilizacion"]);
    expect(motivos("Zeus")).toEqual(expect.arrayContaining(["peso", "dia_de_prueba"]));
    expect(motivos("Mila")).toEqual(
      expect.arrayContaining(["sociabilidad", "dia_de_prueba"]),
    );
    // Sin registro de desparasitación avisa y no bloquea.
    const tobi = evaluarAdmision(perroLlamado("Tobi"), { fecha: HOY });
    expect(tobi.admitido).toBe(true);
    expect(tobi.problemas.map((p) => p.motivo)).toContain("desparasitacion");
  });

  it("las colas de cobros y devoluciones de /admin/pagos", async () => {
    const repo = repoDeCasos(HOY);
    const nombre = (id: string) => datos.perros.find((p) => p.id === id)?.nombre;

    const recargos = await recargosPorDecidir(repo);
    expect(recargos.map((r) => nombre(r.estadia.perroId))).toEqual(["Maia"]);

    const sinCobrar = await diasPorCobrar(repo);
    expect(sinCobrar.map((r) => nombre(r.estadia.perroId))).toEqual(["Tobi"]);

    const saldos = await saldosPorEmitir(repo);
    expect(saldos.map((s) => nombre(s.reserva.perroId))).toEqual(["Luna"]);

    const devoluciones = await devolucionesPorTransferir(repo);
    expect(devoluciones).toHaveLength(1);
    expect(devoluciones[0].cliente.nombre).toBe("Josefa");
    expect(devoluciones[0].cuenta?.numero).toBeTruthy();

    const porConfirmar = await serviciosPorConfirmar(repo);
    expect(porConfirmar).toHaveLength(1);
  });

  it("los planes: uno pagado y uno por confirmar", () => {
    const deRocco = datos.planes.filter((p) => p.perroId === perroLlamado("Rocco").id);
    expect(deRocco.some((p) => planVigente(p, HOY))).toBe(true);

    const deTobi = datos.planes.filter((p) => p.perroId === perroLlamado("Tobi").id);
    expect(deTobi.some((p) => planPorConfirmar(p, HOY))).toBe(true);
  });

  it("el hotel: en curso, por confirmar y con el segundo perro", () => {
    const de = (nombre: string) =>
      datos.reservasHotel.filter((r) => r.perroId === perroLlamado(nombre).id);

    expect(de("Kira").map((r) => r.estado)).toContain("pendiente");
    expect(de("Kira").find((r) => r.estado === "pendiente")?.abonoPagado).toBe(false);
    expect(de("Luna").map((r) => r.estado)).toContain("en_curso");
    const simonAhora = de("Simón").find((r) => r.estado === "en_curso")!;
    expect(simonAhora.cotizacion.descuentos.length).toBeGreaterThan(0);
  });

  it("el cumpleaños, la bandeja y la planilla", async () => {
    const repo = repoDeCasos(HOY);

    const cumpleanos = await cumpleanosDeHoy(repo, HOY);
    expect(cumpleanos.map((c) => c.perro.nombre)).toEqual(["Kira"]);

    expect(datos.mensajes.filter((m) => m.estado === "fallido")).toHaveLength(1);

    // Quien entra hoy por el selector tiene turno, así que ve el botón de fichar.
    const conTurnoHoy = await Promise.all(
      ["Cata", "Jorge"].map((n) => miTurnoDeHoy(repo, idDeStaff(n), HOY)),
    );
    expect(conTurnoHoy.every(Boolean)).toBe(true);

    // Pasado mañana queda una tarde sin nadie: la planilla lo avisa.
    const semana = await semanaDeTurnos(repo, sumarDias(HOY, -3), sumarDias(HOY, 3));
    expect(semana.find((d) => d.fecha === sumarDias(HOY, 2))!.huecos.length).toBeGreaterThan(0);
  });
});

describe("las comidas del día tienen a quién servirle", () => {
  it("cada comida, lo que no dice la ficha y las alergias", async () => {
    const repo = repoDeCasos(HOY);
    const dia = await cargarComidasDelDia(repo, HOY, `${HOY}T15:00:00Z`);
    const nombres = (i: number) => dia.comidas[i].platos.map((p) => p.perro.nombre);

    // Los dos del hotel desayunan y cenan en la casa.
    expect(nombres(0)).toEqual(expect.arrayContaining(["Luna", "Simón"]));
    expect(nombres(2)).toEqual(["Luna", "Simón"]);
    expect(dia.comidas[2].platos[0].queServir).toBe(
      "Proplan · ½ taza · con una cucharada de lata",
    );

    // Maia almuerza, y su alergia va en la misma fila.
    const maia = dia.comidas[1].platos.find((p) => p.perro.nombre === "Maia");
    expect(maia?.alergias).toContain("pollo");

    // Chispa vino a su día de prueba sin la comida anotada.
    expect(dia.porPreguntar.map((p) => p.perro.nombre)).toEqual(["Chispa"]);
  });
});

describe("las tareas diarias parten cargadas", () => {
  it("son las sugeridas, y el botón de cargarlas no las repite", async () => {
    const repo = repoDeCasos(HOY);

    expect(datos.tareasDiarias.map((t) => t.titulo)).toEqual(
      NEGOCIO.tareasDiarias.sugeridas.map((s) => s.titulo),
    );
    expect(await cargarTareasSugeridas(repo)).toEqual([]);
  });

  it("el cuidador abre la pestaña con su lista del día y nada marcado", async () => {
    const repo = repoDeCasos(HOY);
    const dia = await cargarTareasDelDia(repo, HOY);

    // Un jueves: lo de todos los días, con las aguas y los reportes tres
    // veces cada uno. Ni el patio del martes ni las camas del viernes.
    const titulos = dia.tareas.map((t) => t.tarea.titulo);
    expect(titulos).toContain("Desayuno");
    expect(titulos.filter((t) => t === "Recoger cacas y cambiar las aguas")).toHaveLength(3);
    expect(titulos).not.toContain("Lavar el patio");
    expect(dia.resumen.hechas).toBe(0);
    expect(datos.registrosDeTareasDiarias).toEqual([]);
  });
});

describe("los casos se sostienen cualquier día que se regenere", () => {
  // Un mes entero —fines de semana, un día 1, un fin de mes— y las fechas
  // que rompieron una versión anterior: febrero corto (un antiparasitario
  // "de un mes" dura 28 días), el 29 de febrero, y un último día hábil que
  // cae lunes.
  const dias = [
    ...rangoFechas("2026-11-25", "2026-12-31"),
    "2027-02-26",
    "2027-02-28",
    "2027-03-01",
    "2027-03-19",
    "2027-05-31",
    "2028-02-29",
  ];

  it.each(dias)("el %s", async (hoy) => {
    const repo = repoDeCasos(hoy);
    const del = generarSeedDeCasos(hoy);

    expect((await diasDePruebaPorEvaluar(repo, hoy)).length).toBe(2);
    expect((await diasDePruebaQueVienen(repo, hoy)).length).toBe(3);
    expect((await recargosPorDecidir(repo)).length).toBe(1);
    expect((await diasPorCobrar(repo)).length).toBe(1);
    expect((await saldosPorEmitir(repo)).length).toBe(1);
    expect((await devolucionesPorTransferir(repo)).length).toBe(1);

    // Ni con la pantalla de comidas vacía: en el hotel siempre hay alguien.
    const comidas = await cargarComidasDelDia(repo, hoy, `${hoy}T15:00:00Z`);
    expect(comidas.comidas[2].platos.length).toBeGreaterThan(0);

    // Ningún día deja al cuidador con la pestaña Tareas en blanco.
    expect((await cargarTareasDelDia(repo, hoy)).tareas.length).toBeGreaterThan(0);

    const tobi = del.perros.find((p) => p.nombre === "Tobi")!;
    expect(
      del.planes.some((p) => p.perroId === tobi.id && planPorConfirmar(p, hoy)),
    ).toBe(true);

    for (const plan of del.planes) {
      expect(plan.diasUsados).toBeLessThanOrEqual(plan.diasTotales);
    }

    // Lo que ya pasó o está agendado nunca se saltó la admisión de su día.
    const porId = new Map(del.perros.map((p) => [p.id, p]));
    for (const e of del.estadiasJardin) {
      if (e.origen === "dia_de_prueba" || e.estado === "cancelada") continue;
      expect(
        evaluarAdmision(porId.get(e.perroId)!, { fecha: e.fecha }).bloqueos,
        `${porId.get(e.perroId)!.nombre} el ${e.fecha}`,
      ).toEqual([]);
    }

    // Un perro no viene dos veces el mismo día.
    const llaves = del.estadiasJardin
      .filter((e) => e.estado !== "cancelada")
      .map((e) => `${e.perroId} ${e.fecha}`);
    expect(new Set(llaves).size).toBe(llaves.length);

    expect((await cumpleanosDeHoy(repo, hoy)).map((c) => c.perro.nombre)).toEqual([
      "Kira",
    ]);

    // Nunca pasa del cupo, y Rocco está en la casa hoy.
    const ocupantes = [
      ...ocupantesDeReservas(del.reservasHotel),
      ...ocupantesDeEstadias(del.estadiasJardin),
    ];
    expect(calcularOcupacionDia(hoy, ocupantes).pico).toBeLessThanOrEqual(
      NEGOCIO.capacidad.maximoSimultaneo,
    );
    const rocco = del.perros.find((p) => p.nombre === "Rocco")!;
    expect(
      del.estadiasJardin.find((e) => e.perroId === rocco.id && e.fecha === hoy)?.estado,
    ).toBe("presente");
  });
});
