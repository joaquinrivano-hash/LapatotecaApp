import { describe, expect, it } from "vitest";
import {
  comidaQueViene,
  comidasDelDia,
  describirPlato,
  totalDePlatos,
  type VisitaDelDia,
} from "@/lib/rules/comidas";
import { instanteEnHora } from "@/lib/utils/fecha";
import type { Alimentacion, Perro } from "@/lib/types";

const DIA = "2026-06-15";
const en = (hora: string, dia = DIA) => instanteEnHora(dia, hora);

function perro(nombre: string, extra: Partial<Perro> = {}): Perro {
  return {
    id: `perro-${nombre.toLowerCase()}`,
    clienteId: "cli-001",
    nombre,
    raza: "Quiltro",
    pesoKg: 10,
    sexo: "hembra",
    esterilizado: true,
    vacunas: [],
    diaDePrueba: { estado: "aprobado" },
    creadoEn: en("10:00", "2026-01-01"),
    ...extra,
  };
}

function visita(
  quien: Perro,
  desde: string,
  hasta: string,
  extra: Partial<VisitaDelDia> = {},
): VisitaDelDia {
  return {
    perroId: quien.id,
    linea: "jardin",
    desde: en(desde),
    hasta: en(hasta),
    situacion: "en_la_casa",
    ...extra,
  };
}

const DOS_RACIONES: Alimentacion = {
  marca: "Royal Canin",
  unidad: "taza",
  raciones: [
    { cantidad: 0.5, comidas: ["desayuno"] },
    { cantidad: 1, comidas: ["cena"] },
  ],
};

describe("describirPlato", () => {
  it("dice lo de ESA comida, no la línea entera de la ficha", () => {
    expect(describirPlato(DOS_RACIONES, "desayuno")).toBe("Royal Canin · ½ taza");
    expect(describirPlato(DOS_RACIONES, "cena")).toBe("Royal Canin · 1 taza");
  });

  it("si no come en esa comida, no hay plato", () => {
    expect(describirPlato(DOS_RACIONES, "almuerzo")).toBeNull();
  });

  it("una ración que vale para varias comidas sirve en cada una", () => {
    const igual: Alimentacion = {
      marca: "Proplan",
      unidad: "g",
      raciones: [{ cantidad: 120, comidas: ["desayuno", "cena"] }],
    };
    expect(describirPlato(igual, "desayuno")).toBe("Proplan · 120 g");
    expect(describirPlato(igual, "cena")).toBe("Proplan · 120 g");
  });

  it("lleva lo que se le mezcla", () => {
    expect(
      describirPlato(
        { ...DOS_RACIONES, mezclarCon: "una cucharada de lata" },
        "cena",
      ),
    ).toBe("Royal Canin · 1 taza · con una cucharada de lata");
  });

  it("el que no come pellet no lleva marca ni 'con'", () => {
    expect(
      describirPlato(
        {
          marca: "Proplan",
          noComePellet: true,
          mezclarCon: "pollo con arroz, un pote",
          raciones: [{ comidas: ["almuerzo"] }],
        },
        "almuerzo",
      ),
    ).toBe("pollo con arroz, un pote");
  });

  it("con 'otra' medida va lo que escribió el dueño", () => {
    expect(
      describirPlato(
        { unidad: "otra", queCome: "dos sobres grandes", raciones: [{ comidas: ["cena"] }] },
        "cena",
      ),
    ).toBe("dos sobres grandes");
  });

  it("le toca comer y la ficha no dice qué: se dice, no se lo saca", () => {
    expect(describirPlato({ raciones: [{ comidas: ["almuerzo"] }] }, "almuerzo")).toBe(
      "Sin cantidad anotada",
    );
  });

  it("el que no come acá no tiene plato en ninguna comida", () => {
    expect(describirPlato({ ...DOS_RACIONES, noComeAca: true }, "cena")).toBeNull();
    expect(describirPlato(undefined, "cena")).toBeNull();
  });
});

describe("comidasDelDia", () => {
  const rocco = perro("Rocco", { alimentacion: DOS_RACIONES });
  const maia = perro("Maia", {
    alimentacion: {
      marca: "Hill's",
      unidad: "g",
      raciones: [{ cantidad: 120, comidas: ["almuerzo"] }],
      notas: "Si no come, no insistir.",
    },
    alergias: { tiene: true, detalle: "Al pollo." },
  });

  it("siempre trae las tres comidas, en orden y con su hora", () => {
    const dia = comidasDelDia([], [], DIA);
    expect(dia.comidas.map((c) => [c.comida, c.hora])).toEqual([
      ["desayuno", "08:00"],
      ["almuerzo", "13:00"],
      ["cena", "19:30"],
    ]);
    expect(totalDePlatos(dia)).toBe(0);
  });

  it("come el que está en la casa a esa hora", () => {
    // Rocco desayuna y cena según su ficha, pero viene de 9 a 18: acá no le
    // toca ninguna de las dos.
    const dia = comidasDelDia([visita(rocco, "09:00", "18:00")], [rocco], DIA);
    expect(totalDePlatos(dia)).toBe(0);

    // Si está de 7 a 20, las dos.
    const largo = comidasDelDia([visita(rocco, "07:00", "20:00")], [rocco], DIA);
    expect(largo.comidas.map((c) => c.platos.length)).toEqual([1, 0, 1]);
  });

  it("cada plato trae lo que se sirve, la nota y las alergias", () => {
    const dia = comidasDelDia([visita(maia, "09:00", "18:00")], [maia], DIA);
    const [plato] = dia.comidas[1].platos;
    expect(plato).toMatchObject({
      queServir: "Hill's · 120 g",
      notas: "Si no come, no insistir.",
      alergias: "Al pollo.",
    });
  });

  it("alergias sin detalle se avisan igual", () => {
    const sinDetalle = perro("Luna", {
      alimentacion: maia.alimentacion,
      alergias: { tiene: true },
    });
    const dia = comidasDelDia([visita(sinDetalle, "09:00", "18:00")], [sinDetalle], DIA);
    expect(dia.comidas[1].platos[0].alergias).toBe(
      "Tiene alergias, sin detalle anotado",
    );
  });

  it("dentro de una comida van por nombre", () => {
    const zeta = perro("Zeta", { alimentacion: maia.alimentacion });
    const dia = comidasDelDia(
      [visita(zeta, "09:00", "18:00"), visita(maia, "09:00", "18:00")],
      [zeta, maia],
      DIA,
    );
    expect(dia.comidas[1].platos.map((p) => p.perro.nombre)).toEqual(["Maia", "Zeta"]);
  });

  it("un perro con dos visitas el mismo día come una vez por comida", () => {
    const dia = comidasDelDia(
      [
        visita(maia, "07:00", "13:30", { linea: "hotel" }),
        visita(maia, "12:30", "18:00"),
      ],
      [maia],
      DIA,
    );
    expect(dia.comidas[1].platos).toHaveLength(1);
  });

  it("el que no come acá va en su lista, y en ninguna comida", () => {
    const tobi = perro("Tobi", {
      alimentacion: { ...DOS_RACIONES, noComeAca: true },
    });
    const dia = comidasDelDia([visita(tobi, "07:00", "20:00")], [tobi], DIA);
    expect(totalDePlatos(dia)).toBe(0);
    expect(dia.noComenAca.map((n) => n.perro.nombre)).toEqual(["Tobi"]);
    expect(dia.porPreguntar).toEqual([]);
  });

  it("la ficha sin comida, o sin decir en qué comidas, queda por preguntar", () => {
    const sinNada = perro("Coco");
    const sinCuando = perro("Kira", {
      alimentacion: { marca: "Proplan", unidad: "taza", raciones: [{ cantidad: 1, comidas: [] }] },
    });
    const dia = comidasDelDia(
      [visita(sinNada, "09:00", "18:00"), visita(sinCuando, "09:00", "18:00")],
      [sinNada, sinCuando],
      DIA,
    );
    expect(dia.porPreguntar.map((p) => [p.perro.nombre, p.texto])).toEqual([
      ["Coco", "Su ficha no tiene comida anotada"],
      ["Kira", "Proplan · 1 taza"],
    ]);
  });

  it("del que ya se fue queda lo que comió, y nada que preguntar", () => {
    const sinNada = perro("Coco");
    const dia = comidasDelDia(
      [
        visita(maia, "09:00", "14:00", { situacion: "ya_se_fue" }),
        visita(sinNada, "09:00", "14:00", { situacion: "ya_se_fue" }),
      ],
      [maia, sinNada],
      DIA,
    );
    expect(dia.comidas[1].platos[0].visita.situacion).toBe("ya_se_fue");
    expect(dia.porPreguntar).toEqual([]);
  });

  it("una visita de un perro que ya no existe no rompe nada", () => {
    const dia = comidasDelDia([visita(maia, "09:00", "18:00")], [], DIA);
    expect(totalDePlatos(dia)).toBe(0);
  });
});

describe("comidaQueViene", () => {
  const rocco = perro("Rocco", { alimentacion: DOS_RACIONES });
  const maia = perro("Maia", {
    alimentacion: { marca: "Hill's", unidad: "g", raciones: [{ cantidad: 120, comidas: ["almuerzo"] }] },
  });
  const dia = comidasDelDia(
    [visita(rocco, "07:00", "20:00"), visita(maia, "09:00", "18:00")],
    [rocco, maia],
    DIA,
  );

  it("en la mañana es el desayuno", () => {
    expect(comidaQueViene(dia, en("07:30"))?.comida).toBe("desayuno");
  });

  it("servir toma un rato: a las 13:30 sigue siendo el almuerzo", () => {
    expect(comidaQueViene(dia, en("13:30"))?.comida).toBe("almuerzo");
    expect(comidaQueViene(dia, en("13:50"))?.comida).toBe("cena");
  });

  it("se salta la comida en la que no come nadie", () => {
    const soloRocco = comidasDelDia([visita(rocco, "07:00", "20:00")], [rocco], DIA);
    expect(comidaQueViene(soloRocco, en("10:00"))?.comida).toBe("cena");
  });

  it("pasada la cena ya no viene ninguna", () => {
    expect(comidaQueViene(dia, en("21:00"))).toBeNull();
  });
});
