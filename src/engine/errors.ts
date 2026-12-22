/** Normalize Tauri invoke / DOM / plain-object failures into a readable message. */
export function invokeErrorMessage(error: unknown, fallback = "Request failed"): string {
  if (typeof error === "string" && error.trim()) {
    return error.trim();
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }
  if (error && typeof error === "object") {
    const record = error as Record<string, unknown>;
    for (const key of ["message", "error", "msg"]) {
      const value = record[key];
      if (typeof value === "string" && value.trim()) {
        return value.trim();
      }
    }
    try {
      const json = JSON.stringify(error);
      if (json && json !== "{}") {
        return json.slice(0, 300);
      }
    } catch {
      // ignore
    }
  }
  return fallback;
}
