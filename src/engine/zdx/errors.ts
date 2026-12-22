import type { CheckStatus } from "../types";

export interface ZdxApiErrorView {
  /** True when OneAPI rejected ZDX with a plan/entitlement-style 403. */
  apiUnavailable: boolean;
  status: CheckStatus;
  summary: string;
  evidence: string[];
  /** Short reason for skipping dependent ZDX checks. */
  skipReason: string;
}

/**
 * Map a ZDX OneAPI failure into a reportable check outcome.
 * A 403 "Not authorized" with a valid ZPA token usually means ZDX Standard
 * (API needs Advanced / Advanced Plus), not bad credentials.
 */
export function classifyZdxApiError(error: unknown): ZdxApiErrorView {
  const message = error instanceof Error ? error.message : "ZDX request failed";
  const evidence = [message];
  const unauthorized =
    /\b403\b/.test(message) && /not authorized|forbidden|unauthorized/i.test(message);

  if (unauthorized) {
    return {
      apiUnavailable: true,
      status: "warn",
      summary:
        "ZDX OneAPI returned 403 Not authorized. That usually means this tenant is on ZDX Standard; device, path, and probe APIs need ZDX Advanced or Advanced Plus. ZCC can still show ZDX enabled.",
      evidence,
      skipReason: "ZDX OneAPI is unavailable (likely ZDX Standard; Advanced or Advanced Plus is required).",
    };
  }

  return {
    apiUnavailable: false,
    status: "fail",
    summary: message,
    evidence,
    skipReason: "ZDX authentication or API request failed.",
  };
}
