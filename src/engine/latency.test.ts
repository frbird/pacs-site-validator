import { describe, expect, it } from "vitest";
import { scoreLatency } from "./latency";

describe("scoreLatency", () => {
  it("bands 34, 35, 45, and 46 ms", () => {
    expect(scoreLatency(34).status).toBe("pass");
    expect(scoreLatency(35).status).toBe("warn");
    expect(scoreLatency(45).status).toBe("warn");
    expect(scoreLatency(46).status).toBe("fail");
  });
});
