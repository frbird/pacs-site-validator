import { describe, expect, it } from "vitest";
import { classifyZdxApiError } from "./errors";

describe("classifyZdxApiError", () => {
  it("treats OneAPI 403 Not authorized as ZDX Standard / API unavailable", () => {
    const view = classifyZdxApiError(new Error("OneAPI 403: Not authorized to perform this action"));
    expect(view.apiUnavailable).toBe(true);
    expect(view.status).toBe("warn");
    expect(view.summary).toContain("ZDX Standard");
    expect(view.summary).toContain("Advanced");
    expect(view.skipReason).toContain("ZDX Standard");
    expect(view.evidence[0]).toContain("403");
  });

  it("keeps other errors as hard failures", () => {
    const view = classifyZdxApiError(new Error("OneAPI 401: invalid_token"));
    expect(view.apiUnavailable).toBe(false);
    expect(view.status).toBe("fail");
    expect(view.summary).toContain("401");
  });
});
