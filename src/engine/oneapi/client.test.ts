import { describe, expect, it } from "vitest";
import { apiBase, tokenForm, tokenUrl, type OneApiConfig } from "./client";

const config: OneApiConfig = {
  vanityDomain: "example",
  clientId: "client",
  clientSecret: "super-secret-value",
  customerId: "1",
  cloud: "",
};

describe("oneapi urls", () => {
  it("omits a cloud suffix for production and adds one for beta", () => {
    expect(tokenUrl(config)).toBe("https://example.zslogin.net/oauth2/v1/token");
    expect(apiBase(config)).toBe("https://api.zsapi.net");
    expect(tokenUrl({ ...config, cloud: "production" })).toBe("https://example.zslogin.net/oauth2/v1/token");
    expect(tokenUrl({ ...config, cloud: "beta" })).toBe("https://example.zsloginbeta.net/oauth2/v1/token");
    expect(apiBase({ ...config, cloud: "beta" })).toBe("https://api.beta.zsapi.net");
  });

  it("puts the secret only in the token form", () => {
    expect(tokenForm(config)).toContain("super-secret-value");
    expect(tokenUrl(config)).not.toContain("super-secret-value");
  });
});
