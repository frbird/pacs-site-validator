import { describe, expect, it } from "vitest";
import { hostsForProduct, PRODUCTS } from "./products";

describe("hostsForProduct", () => {
  it("creates Visage render hosts on 6100 and a backend on 443", () => {
    const visage = PRODUCTS.find((product) => product.id === "visage");
    expect(visage?.ready).toBe(true);
    const hosts = hostsForProduct(visage!, { render: 2 });
    expect(hosts).toHaveLength(3);
    expect(hosts.filter((host) => host.roleId === "render").map((host) => host.port)).toEqual([6100, 6100]);
    expect(hosts.find((host) => host.roleId === "backend")?.port).toBe(443);
  });

  it("keeps Fuji and Sectra unavailable for now", () => {
    expect(PRODUCTS.find((product) => product.id === "fuji")?.ready).toBe(false);
    expect(PRODUCTS.find((product) => product.id === "sectra")?.ready).toBe(false);
  });
});
