import { describe, expect, it } from "vitest";
import {
  configuracionPorDefecto,
  reparosDeAlta,
  revisarAltaDePerro,
  vacunasVencidas,
  type BorradorDePerro,
} from "@/lib/rules/alta-perro";
import { NEGOCIO } from "@/lib/config/negocio";
import type { Configuracion } from "@/lib/types";

const HOY = "2026-09-28";

/**
 * La configuración con todo exigido.
 *
 * Se escribe acá y no se toma de `configuracionPorDefecto()` a propósito: la
 * lista por defecto va creciendo a medida que el formulario aprende a pedir
 * cada campo, y estos tests son sobre la regla, no sobre ese calendario.
 */
const CONFIG: Configuracion = {
  ...configuracionPorDefecto("2026-09-01T12:00:00.000Z"),
  vacunasObligatorias: ["octuple", "antirrabica", "kc"],
  camposObligatorios: [
    "fechaNacimiento",
    "foto",
    "carnetVacunas",
    "alimentacion",
    "antiparasitario",
  ],
};

/** Una ficha que pasa todo, para ir sacándole cosas. */
function completo(cambios: Partial<BorradorDePerro> = {}): BorradorDePerro {
  return {
    nombre: "Pelusa",
    raza: "Quiltro",
    pesoKg: 9,
    sexo: "hembra",
    esterilizado: true,
    fechaNacimiento: "2022-03-10",
    fotoUrl: "data:image/jpeg;base64,aG9sYQ==",
    carnetVacunasUrls: ["data:image/jpeg;base64,aG9sYQ=="],
    vacunas: [
      { tipo: "octuple", fechaAplicacion: "2026-06-01" },
      { tipo: "antirrabica", fechaAplicacion: "2026-06-01" },
      { tipo: "kc", fechaAplicacion: "2026-06-01" },
    ],
    antiparasitario: { ultimaAplicacion: "2026-09-01", mesesDeDuracion: 1 },
    alimentacion: {
      marca: "Proplan",
      unidad: "taza",
      raciones: [{ cantidad: 1, comidas: ["almuerzo"] }],
    },
    ...cambios,
  };
}

const campos = (borrador: BorradorDePerro, configuracion = CONFIG) =>
  revisarAltaDePerro(borrador, configuracion, HOY).map((f) => f.campo);

describe("revisarAltaDePerro", () => {
  it("no encuentra nada que falte en una ficha completa", () => {
    expect(revisarAltaDePerro(completo(), CONFIG, HOY)).toEqual([]);
  });

  it("exige elegir si está castrado: no hay valor por defecto", () => {
    expect(campos(completo({ esterilizado: undefined }))).toContain(
      "esterilizado",
    );
    // Decir que NO está castrado es una respuesta, no un campo vacío.
    expect(campos(completo({ esterilizado: false }))).not.toContain(
      "esterilizado",
    );
  });

  it("pide los datos básicos", () => {
    expect(
      campos({ nombre: "", raza: "", pesoKg: 0, alimentacion: undefined }),
    ).toEqual(
      expect.arrayContaining(["nombre", "raza", "pesoKg", "sexo", "esterilizado"]),
    );
  });

  it("no acepta una fecha de nacimiento futura", () => {
    expect(campos(completo({ fechaNacimiento: "2027-01-01" }))).toContain(
      "fechaNacimiento",
    );
  });

  it("pide las hojas del carnet y la foto del perro", () => {
    expect(campos(completo({ carnetVacunasUrls: [] }))).toContain(
      "carnetVacunasUrls",
    );
    expect(campos(completo({ fotoUrl: undefined }))).toContain("fotoUrl");
  });

  it("pide cuándo se puso cada vacuna obligatoria, por su nombre", () => {
    const faltan = revisarAltaDePerro(
      completo({ vacunas: [{ tipo: "octuple", fechaAplicacion: "2026-06-01" }] }),
      CONFIG,
      HOY,
    );

    expect(faltan.map((f) => f.campo)).toEqual([
      "vacuna-antirrabica",
      "vacuna-kc",
    ]);
    expect(faltan[0].mensaje).toContain("antirrábica");
    expect(faltan[0].mensaje).toContain("pusieron");
  });

  it("no acepta una vacuna con fecha futura", () => {
    expect(
      campos(
        completo({ vacunas: [{ tipo: "octuple", fechaAplicacion: "2027-01-01" }] }),
      ),
    ).toContain("vacuna-octuple");
  });

  it("la comida está incompleta si le falta cualquiera de los datos", () => {
    const base = { marca: "Proplan", unidad: "taza" as const };

    // Sin comidas.
    expect(
      campos(
        completo({
          alimentacion: { ...base, raciones: [{ cantidad: 1, comidas: [] }] },
        }),
      ),
    ).toContain("alimentacion");

    // Sin marca.
    expect(
      campos(
        completo({
          alimentacion: {
            ...base,
            marca: "",
            raciones: [{ cantidad: 1, comidas: ["cena"] }],
          },
        }),
      ),
    ).toContain("alimentacion");

    // Sin cantidad.
    expect(
      campos(
        completo({
          alimentacion: { ...base, raciones: [{ comidas: ["cena"] }] },
        }),
      ),
    ).toContain("alimentacion");

    // Sin medida.
    expect(
      campos(
        completo({
          alimentacion: {
            marca: "Proplan",
            raciones: [{ cantidad: 1, comidas: ["cena"] }],
          },
        }),
      ),
    ).toContain("alimentacion");
  });

  it("con \"otra\" basta con que cuente qué come", () => {
    // La pantalla no le muestra el catálogo de marcas en ese camino, así
    // que exigírselo dejaría el alta trancada pidiendo algo invisible.
    expect(
      campos(
        completo({
          alimentacion: {
            unidad: "otra",
            marca: "",
            queCome: "un sobre en la mañana",
            raciones: [{ comidas: ["desayuno"] }],
          },
        }),
      ),
    ).not.toContain("alimentacion");

    // Pero sin contar qué come, no se sabe qué servirle.
    expect(
      campos(
        completo({
          alimentacion: {
            unidad: "otra",
            queCome: "",
            raciones: [{ comidas: ["desayuno"] }],
          },
        }),
      ),
    ).toContain("alimentacion");
  });

  it("no comer acá es una respuesta, no una ficha a medias", () => {
    // Exigirle además la marca y las tazas sería pedirle los datos de una
    // comida que nadie va a servir, y dejaría el alta trancada.
    expect(
      campos(completo({ alimentacion: { raciones: [], noComeAca: true } })),
    ).not.toContain("alimentacion");
  });

  it("sin pellet, lo que vale es con qué se reemplaza", () => {
    expect(
      campos(
        completo({
          alimentacion: { raciones: [], noComePellet: true, mezclarCon: "" },
        }),
      ),
    ).toContain("alimentacion");

    expect(
      campos(
        completo({
          alimentacion: {
            raciones: [],
            noComePellet: true,
            mezclarCon: "133 g de lata",
          },
        }),
      ),
    ).not.toContain("alimentacion");
  });

  it("acepta varias porciones, pero todas tienen que estar completas", () => {
    const base = { marca: "Proplan", unidad: "taza" as const };

    expect(
      campos(
        completo({
          alimentacion: {
            ...base,
            raciones: [
              { cantidad: 0.5, comidas: ["desayuno"] },
              { cantidad: 1, comidas: ["cena"] },
            ],
          },
        }),
      ),
    ).not.toContain("alimentacion");

    // La segunda a medias invalida el conjunto: media ración anotada parece
    // que está y no está.
    expect(
      campos(
        completo({
          alimentacion: {
            ...base,
            raciones: [
              { cantidad: 0.5, comidas: ["desayuno"] },
              { cantidad: 1, comidas: [] },
            ],
          },
        }),
      ),
    ).toContain("alimentacion");
  });
});

describe("lo que Administración decide", () => {
  const sinExigencias: Configuracion = {
    ...configuracionPorDefecto("2026-09-01T12:00:00.000Z"),
    vacunasObligatorias: [],
    camposObligatorios: [],
  };

  it("sin exigencias, basta con los datos básicos", () => {
    expect(
      revisarAltaDePerro(
        { nombre: "Pelusa", raza: "Quiltro", pesoKg: 9, sexo: "hembra", esterilizado: true },
        sinExigencias,
        HOY,
      ),
    ).toEqual([]);
  });

  it("agregar un campo obligatorio lo hace aparecer", () => {
    expect(
      campos(completo({ carnetVacunasUrls: [] }), {
        ...sinExigencias,
        camposObligatorios: ["carnetVacunas"],
      }),
    ).toEqual(["carnetVacunasUrls"]);
  });

  it("exigir una sola vacuna deja pasar las otras dos", () => {
    expect(
      campos(completo({ vacunas: [] }), {
        ...sinExigencias,
        vacunasObligatorias: ["antirrabica"],
      }),
    ).toEqual(["vacuna-antirrabica"]);
  });
});

describe("reparosDeAlta", () => {
  const reparos = (borrador: BorradorDePerro) =>
    reparosDeAlta(borrador, CONFIG, HOY);

  it("una ficha sana no tiene reparos", () => {
    expect(reparos(completo())).toEqual([]);
  });

  // Hasta el 25-12-2026 el peso se conversaba: la cuenta se creaba y
  // Administración podía habilitar al perro. Ya no hay excepción.
  it("el peso de más bloquea la cuenta, sin vuelta", () => {
    const [reparo] = reparos(completo({ pesoKg: 25 }));

    expect(reparo.bloquea).toBe(true);
    expect(reparo.mensaje).toContain(`${NEGOCIO.admision.pesoMaximoKg} kg`);
  });

  it("apenas pasado el máximo ya bloquea", () => {
    const [reparo] = reparos(
      completo({ pesoKg: NEGOCIO.admision.pesoMaximoKg + 0.1 }),
    );
    expect(reparo.bloquea).toBe(true);
  });

  it("el peso justo en el máximo no es un reparo", () => {
    expect(
      reparos(completo({ pesoKg: NEGOCIO.admision.pesoMaximoKg })),
    ).toEqual([]);
  });

  it("un macho sin castrar bloquea", () => {
    const [reparo] = reparos(
      completo({ sexo: "macho", esterilizado: false, fechaNacimiento: "2024-01-01" }),
    );

    expect(reparo.bloquea).toBe(true);
    expect(reparo.mensaje).toContain("castrados");
  });

  // Hasta el 25-12-2026 al cachorro de menos de 7 meses no se le exigía.
  it("y un cachorro de cuatro meses también: no hay excepción por edad", () => {
    const [reparo] = reparos(
      completo({
        sexo: "macho",
        esterilizado: false,
        fechaNacimiento: "2026-05-28",
      }),
    );

    expect(reparo.bloquea).toBe(true);
    expect(reparo.mensaje).toContain("cachorros");
  });

  it("un macho con sobrepeso y sin castrar trae los dos motivos", () => {
    const todos = reparos(
      completo({ pesoKg: 25, sexo: "macho", esterilizado: false }),
    );
    expect(todos.filter((r) => r.bloquea)).toHaveLength(2);
  });

  it("mientras no contesta si está castrado, no es un bloqueo: lo pide la ficha", () => {
    expect(
      reparos(completo({ sexo: "macho", esterilizado: undefined })),
    ).toEqual([]);
  });

  it("una hembra sin castrar nunca es un reparo", () => {
    expect(
      reparos(completo({ sexo: "hembra", esterilizado: false })),
    ).toEqual([]);
  });

  it("una vacuna vencida avisa, pero no bloquea: tiene vuelta", () => {
    const [reparo] = reparos(
      completo({ vacunas: [{ tipo: "octuple", fechaAplicacion: "2024-01-01" }] }),
    );

    expect(reparo.bloquea).toBe(false);
    expect(reparo.mensaje).toContain("óctuple");
    expect(reparo.mensaje).toContain("vencida");
  });

  it("un antiparasitario vencido avisa, pero no bloquea", () => {
    const [reparo] = reparos(
      completo({
        antiparasitario: { ultimaAplicacion: "2026-07-01", mesesDeDuracion: 1 },
      }),
    );

    expect(reparo.bloquea).toBe(false);
    expect(reparo.mensaje).toContain("antiparasitario");
    expect(reparo.mensaje).toContain("día de prueba");
  });

  it("uno de 3 meses dado hace dos sigue vigente", () => {
    expect(
      reparos(
        completo({
          antiparasitario: { ultimaAplicacion: "2026-07-28", mesesDeDuracion: 3 },
        }),
      ),
    ).toEqual([]);
  });
});

describe("vacunasVencidas", () => {
  it("compara contra la duración que configuró Administración", () => {
    const puestaHace13Meses = {
      vacunas: [{ tipo: "octuple" as const, fechaAplicacion: "2025-08-01" }],
    };

    // Con 12 meses de duración está vencida…
    expect(vacunasVencidas(puestaHace13Meses, CONFIG, HOY)).toEqual(["octuple"]);

    // …y con 24 no.
    expect(
      vacunasVencidas(
        puestaHace13Meses,
        {
          ...CONFIG,
          duracionVacunasMeses: { ...CONFIG.duracionVacunasMeses, octuple: 24 },
        },
        HOY,
      ),
    ).toEqual([]);
  });

  it("una vacuna que no declaró no cuenta como vencida", () => {
    expect(vacunasVencidas({ vacunas: [] }, CONFIG, HOY)).toEqual([]);
  });
});
