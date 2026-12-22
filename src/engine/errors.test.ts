import { describe, expect, it } from "vitest";
import { invokeErrorMessage } from "./errors";

describe("invokeErrorMessage", () => {
  it("reads Error, string, and Tauri-style objects", () => {
    expect(invokeErrorMessage(new Error("spawn failed"))).toBe("spawn failed");
    expect(invokeErrorMessage("bundled missing")).toBe("bundled missing");
    expect(invokeErrorMessage({ message: "Operation not permitted" })).toBe("Operation not permitted");
    expect(invokeErrorMessage({ error: "invalid_client" })).toBe("invalid_client");
    expect(invokeErrorMessage(null, "iperf3 failed")).toBe("iperf3 failed");
  });
});
