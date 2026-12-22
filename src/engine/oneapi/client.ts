export interface OneApiConfig {
  vanityDomain: string;
  clientId: string;
  clientSecret: string;
  customerId: string;
  cloud: string;
}

export interface HttpResponse {
  status: number;
  body: unknown;
  text: string;
}

export type HttpPoster = (url: string, body: string, headers: Record<string, string>) => Promise<HttpResponse>;
export type HttpGetter = (url: string, headers: Record<string, string>) => Promise<HttpResponse>;

function cloudName(cloud: string): string {
  return cloud.trim().toLowerCase();
}

function isProduction(cloud: string): boolean {
  const name = cloudName(cloud);
  return name === "" || name === "production" || name === "prod" || name === "default";
}

/** Production Zidentity omits a cloud suffix. beta becomes zsloginbeta.net. */
export function tokenUrl(config: OneApiConfig): string {
  const vanity = config.vanityDomain.trim();
  if (isProduction(config.cloud)) {
    return `https://${vanity}.zslogin.net/oauth2/v1/token`;
  }
  return `https://${vanity}.zslogin${cloudName(config.cloud)}.net/oauth2/v1/token`;
}

export function apiBase(config: OneApiConfig): string {
  if (isProduction(config.cloud)) {
    return "https://api.zsapi.net";
  }
  return `https://api.${cloudName(config.cloud)}.zsapi.net`;
}

export function tokenForm(config: OneApiConfig): string {
  const body = new URLSearchParams();
  body.set("grant_type", "client_credentials");
  body.set("client_id", config.clientId);
  body.set("client_secret", config.clientSecret);
  body.set("audience", "https://api.zscaler.com");
  return body.toString();
}

function safeMessage(status: number, text: string): string {
  const collapsed = text.replace(/\s+/g, " ").slice(0, 180);
  return `OneAPI ${status}${collapsed ? `: ${collapsed}` : ""}`;
}

export class OneApiClient {
  private token = "";

  constructor(
    private config: OneApiConfig,
    private post: HttpPoster,
    private get: HttpGetter,
  ) {}

  clear(): void {
    this.token = "";
    this.config = { ...this.config, clientSecret: "" };
  }

  private async authorize(): Promise<void> {
    if (this.token) {
      return;
    }
    const response = await this.post(tokenUrl(this.config), tokenForm(this.config), {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    });
    const record = response.body && typeof response.body === "object" ? (response.body as Record<string, unknown>) : null;
    const access = record && typeof record.access_token === "string" ? record.access_token : "";
    if (response.status >= 300 || !access) {
      throw new Error(safeMessage(response.status, response.text));
    }
    this.token = access;
  }

  async getJson(path: string): Promise<unknown> {
    await this.authorize();
    const url = `${apiBase(this.config)}${path.startsWith("/") ? path : `/${path}`}`;
    const response = await this.get(url, {
      Accept: "application/json",
      Authorization: `Bearer ${this.token}`,
    });
    if (response.status >= 300) {
      throw new Error(safeMessage(response.status, response.text));
    }
    return response.body;
  }
}

export interface ZscalerApi {
  listDevices(): Promise<unknown>;
  getDevice(deviceId: string): Promise<unknown>;
  listApplications(): Promise<unknown>;
  listCloudPathProbes(deviceId: string, appId: string): Promise<unknown>;
  getCloudPath(deviceId: string, appId: string, probeId: string): Promise<unknown>;
  getApplicationMetric(appId: string): Promise<unknown>;
  listApplicationSegments(search: string): Promise<unknown>;
  getServerGroup(id: string): Promise<unknown>;
  listConnectors(): Promise<unknown>;
  listConnectorGroups(): Promise<unknown>;
}

export function zscalerApi(client: OneApiClient, customerId: string): ZscalerApi {
  const since = "since=24";
  return {
    listDevices: () => client.getJson(`/zdx/v1/devices?${since}`),
    getDevice: (deviceId) => client.getJson(`/zdx/v1/devices/${encodeURIComponent(deviceId)}?${since}`),
    listApplications: () => client.getJson(`/zdx/v1/apps?${since}`),
    listCloudPathProbes: (deviceId, appId) =>
      client.getJson(`/zdx/v1/devices/${encodeURIComponent(deviceId)}/apps/${encodeURIComponent(appId)}/cloudpath-probes?${since}`),
    getCloudPath: (deviceId, appId, probeId) =>
      client.getJson(
        `/zdx/v1/devices/${encodeURIComponent(deviceId)}/apps/${encodeURIComponent(appId)}/cloudpath-probes/${encodeURIComponent(probeId)}/cloudpath?${since}`,
      ),
    getApplicationMetric: (appId) => client.getJson(`/zdx/v1/apps/${encodeURIComponent(appId)}/metrics?${since}`),
    listApplicationSegments: (search) =>
      client.getJson(
        `/zpa/mgmtconfig/v1/admin/customers/${encodeURIComponent(customerId)}/application?search=${encodeURIComponent(search)}&pagesize=100`,
      ),
    getServerGroup: (id) =>
      client.getJson(`/zpa/mgmtconfig/v1/admin/customers/${encodeURIComponent(customerId)}/serverGroup/${encodeURIComponent(id)}`),
    listConnectors: () =>
      client.getJson(`/zpa/mgmtconfig/v1/admin/customers/${encodeURIComponent(customerId)}/connector?pagesize=500`),
    listConnectorGroups: () =>
      client.getJson(`/zpa/mgmtconfig/v1/admin/customers/${encodeURIComponent(customerId)}/appConnectorGroup?pagesize=200`),
  };
}
