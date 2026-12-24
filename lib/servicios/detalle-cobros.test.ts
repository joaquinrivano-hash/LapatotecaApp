import { describe, expect, it } from "vitest";
import { generarSeedDeCasos } from "@/lib/data/seed-casos";
import { crearAlmacenMemoria, crearRepositorioLocal } from "@/lib/repo";
import { totalMostrado } from "@/lib/rules/detalle-cobro";
import type { Pago } from "@/lib/types";
import { cargarCobrosDeCliente, situacionDeCobro } from "./detalle-cobros";

const HOY = "2026-12-03";

const pago = (datos: Partial<Pago>): Pago => ({
  id: "p",
  clienteId: "c",
  concepto: "dia_suelto",
  monto: 18_000,
  estado: "pendiente",
  emitidoEn: "2026-12-01T15:00:00.000Z",
  ...datos,
});

describe("situacionDeCobro", () => {
  it("lo pendiente está por cobrar, y vencido cuando pasó su fecha", () => {
    expect(situacionDeCobro(pago({}), HOY)).toBe("por_cobrar");
    expect(situacionDeCobro(pago({ venceEn: "2026-12-10" }), HOY)).toBe(
      "por_cobrar",
    );
    expect(situacionDeCobro(pago({ venceEn: "2026-12-01" }), HOY)).toBe(
      "vencido",
    );
  });

  it("lo pagado está pagado aunque haya vencido antes", () => {
    expect(
      situacionDeCobro(pago({ estado: "pagado", venceEn: "2026-11-01" }), HOY),
    ).toBe("pagado");
  });

  it("lo reembolsado con monto se debe devolver, hasta que se transfiere", () => {
    expect(situacionDeCobro(pago({ estado: "reembolsado" }), HOY)).toBe(
      "por_devolver",
    );
    expect(
      situacionDeCobro(
        pago({
          estado: "reembolsado",
          devolucionTransferidaEn: "2026-12-02T15:00:00.000Z",
        }),
        HOY,
      ),
    ).toBe("devuelto");
  });

  it("en cero es la constancia: un recargo se perdonó, lo demás se anuló", () => {
    expect(
      situacionDeCobro(
        pago({ concepto: "recargo_jardin", monto: 0, estado: "reembolsado" }),
        HOY,
      ),
    ).toBe("perdonado");
    expect(
      situacionDeCobro(pago({ monto: 0, estado: "reembolsado" }), HOY),
    ).toBe("anulado");
  });
});

describe("cargarCobrosDeCliente", () => {
  const datos = generarSeedDeCasos(HOY);
  const repo = crearRepositorioLocal({
    almacen: crearAlmacenMemoria(),
    hoy: HOY,
    escenario: "casos",
  });
  const cliente = (nombre: string) =>
    datos.clientes.find((c) => c.nombre === nombre)!;

  it("trae todos los cobros del cliente, del más nuevo al más viejo", async () => {
    const camila = cliente("Camila");
    const cobros = await cargarCobrosDeCliente(repo, camila.id, HOY);

    expect(cobros).toHaveLength(
      datos.pagos.filter((p) => p.clienteId === camila.id).length,
    );
    const fechas = cobros.map((c) => c.pago.emitidoEn);
    expect(fechas).toEqual([...fechas].sort().reverse());
    expect(cobros.every((c) => c.pago.clienteId === camila.id)).toBe(true);
  });

  it("incluye lo perdonado, que al dueño no se le muestra", async () => {
    // Camila tiene un retiro tarde de Rocco ya perdonado.
    const cobros = await cargarCobrosDeCliente(repo, cliente("Camila").id, HOY);
    const perdonado = cobros.find((c) => c.situacion === "perdonado");

    expect(perdonado).toBeDefined();
    expect(perdonado!.detalle.titulo).toBe("Retiro tarde de Rocco");
    expect(perdonado!.detalle.lineas[0].concepto).toBe("Recargo perdonado");
  });

  it("cada uno llega explicado, y la explicación suma lo cobrado", async () => {
    for (const c of datos.clientes) {
      const cobros = await cargarCobrosDeCliente(repo, c.id, HOY);
      for (const { pago: p, detalle } of cobros) {
        expect(totalMostrado(detalle), `${c.nombre} ${p.concepto}`).toBe(
          p.monto,
        );
      }
    }
  });
});
