import { describe, expect, it } from "vitest";
import { classifyAddress } from "./ip";

describe("classifyAddress", () => {
  it("treats RFC1918 as internal and 100.64/10 as Zscaler", () => {
    expect(classifyAddress("10.1.1.1")).toBe("internal");
    expect(classifyAddress("172.16.5.5")).toBe("internal");
    expect(classifyAddress("192.168.0.10")).toBe("internal");
    expect(classifyAddress("100.64.0.1")).toBe("zscaler");
    expect(classifyAddress("100.127.1.1")).toBe("zscaler");
    expect(classifyAddress("8.8.8.8")).toBe("internet");
    expect(classifyAddress("172.32.0.1")).toBe("internet");
    expect(classifyAddress("not-an-ip")).toBe("unknown");
  });
});
