import { useEffect, useMemo, useState } from "react";
import logo from "../assets/zscaler-logo.png";
import { hostsForProduct, PRODUCTS, type HostField, type ProductId } from "../engine/products";
import type { CheckStatus, PathView, SiteReport } from "../engine/types";
import { executeRun, exportReport, finishSession, prepareMachine } from "../platform/tauriPlatform";
import { HelpTip } from "./HelpTip";

const STATUS_CLASS: Record<CheckStatus, string> = {
  pass: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  warn: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  fail: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  unknown: "bg-slate-500/15 text-slate-700 dark:text-slate-300",
  skipped: "bg-zinc-500/15 text-zinc-600 dark:text-zinc-400",
};

const HELP = {
  siteName:
    "Name of the reading site or location being validated. Example: Memorial Hospital reading room — Austin.",
  vanity:
    "Your tenant’s Zidentity vanity name only, not a full URL. Example: if login is https://acmecorp.zslogin.net, enter acmecorp.",
  clientId: "OneAPI OAuth client id from the ZIdentity admin console for this customer tenant.",
  clientSecret:
    "OneAPI client secret. Kept in React memory only for this process. Finish and wipe clears the form and closes the app. Closing with the window control also drops memory — nothing is written to disk except theme preference and any report you export.",
  customerId: "ZPA customer id. Required for App Connector and segment checks.",
  cloud:
    "Leave blank for production. Enter beta or another non-production cloud only when the tenant uses that ZIdentity environment. Example: blank → https://acmecorp.zslogin.net; beta → https://acmecorp.zsloginbeta.net.",
  products:
    "Select the PACS products to validate at this site. Visage is ready now. Fuji Synapse and Sectra appear so you can plan, but their fields stay locked until support is added.",
  visageRenders:
    "How many Visage render servers this site uses. One FQDN field appears per render server. Default port is 6100; change it if the site uses a custom port.",
  visageBackend: "Visage backend server FQDN. Default port is TCP 443; change it if needed.",
  iperf:
    "Optional throughput check. Requires iperf3 3.21 on PATH and an iperf3 server on the same network as the PACS servers, published through ZPA. The tool always runs a reverse download (server sends to this workstation). Leave this off if no iperf3 server is available.",
  iperfHost:
    "ZPA FQDN of the customer iperf3 server near the PACS system. Example: iperf-pacs.customer.com. There is no direct-to-server path outside ZPA.",
  iperfPort: "iperf3 listen port on that server. Default 5201.",
};

function readTheme(): boolean {
  if (typeof window === "undefined") {
    return true;
  }
  const saved = window.localStorage.getItem("pacs-site-validator-theme");
  if (saved === "light") {
    return false;
  }
  return true;
}

export function App() {
  const [dark, setDark] = useState(readTheme);
  const [siteName, setSiteName] = useState("");
  const [selected, setSelected] = useState<ProductId[]>(["visage"]);
  const [renderCount, setRenderCount] = useState(1);
  const [hosts, setHosts] = useState<HostField[]>(() =>
    hostsForProduct(PRODUCTS.find((product) => product.id === "visage")!, { render: 1 }),
  );
  const [vanity, setVanity] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [cloud, setCloud] = useState("");
  const [iperfOn, setIperfOn] = useState(false);
  const [iperfHost, setIperfHost] = useState("");
  const [iperfPort, setIperfPort] = useState("5201");
  const [formats, setFormats] = useState<string[]>(["html"]);
  const [running, setRunning] = useState(false);
  const [exported, setExported] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState<SiteReport | null>(null);

  useEffect(() => {
    void prepareMachine().catch(() => undefined);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    window.localStorage.setItem("pacs-site-validator-theme", dark ? "dark" : "light");
  }, [dark]);

  useEffect(() => {
    const visage = PRODUCTS.find((product) => product.id === "visage");
    if (!visage || !selected.includes("visage")) {
      setHosts((current) => current.filter((host) => host.productId !== "visage"));
      return;
    }
    setHosts((current) => {
      const others = current.filter((host) => host.productId !== "visage");
      return [...others, ...hostsForProduct(visage, { render: renderCount }, current)];
    });
  }, [selected, renderCount]);

  const visageHosts = useMemo(() => hosts.filter((host) => host.productId === "visage"), [hosts]);

  function toggleProduct(id: ProductId) {
    const product = PRODUCTS.find((item) => item.id === id);
    if (!product?.ready) {
      return;
    }
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  function updateHost(key: string, patch: Partial<HostField>) {
    setHosts((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  async function onRun() {
    setRunning(true);
    setError("");
    setExported(false);
    try {
      const productName = (id: ProductId) => PRODUCTS.find((product) => product.id === id)?.name ?? id;
      const next = await executeRun({
        siteName,
        targets: hosts
          .filter((host) => selected.includes(host.productId) && host.fqdn.trim())
          .map((host) => ({
            name: `${productName(host.productId)} ${host.label}`,
            fqdn: host.fqdn.trim(),
            port: Number(host.port) || 443,
          })),
        vanityDomain: vanity,
        clientId,
        clientSecret,
        customerId,
        cloud,
        iperfEnabled: iperfOn,
        iperfHost,
        iperfPort: Number(iperfPort) || 5201,
      });
      setReport(next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The run failed.");
    } finally {
      setRunning(false);
    }
  }

  async function onExport() {
    if (!report) {
      return;
    }
    setError("");
    try {
      const saved = await exportReport(report, clientSecret, formats);
      if (saved.length > 0) {
        setExported(true);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Export failed.");
    }
  }

  async function onFinish() {
    if (report && !exported && !window.confirm("No report has been exported. Finish and wipe this run?")) {
      return;
    }
    setSiteName("");
    setVanity("");
    setClientId("");
    setClientSecret("");
    setCustomerId("");
    setCloud("");
    setIperfOn(false);
    setIperfHost("");
    setIperfPort("5201");
    setReport(null);
    setError("");
    setExported(false);
    setHosts((current) => current.map((host) => ({ ...host, fqdn: "" })));
    try {
      await finishSession();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Finish and wipe failed.");
    }
  }

  return (
    <div className="bg-page min-h-screen">
      <header className="bg-header flex items-center justify-between gap-4 px-6 py-4 text-white">
        <div className="flex items-center gap-4">
          <img src={logo} alt="Zscaler" className="h-8 w-auto max-w-[180px] object-contain" />
          <div>
            <p className="text-xs uppercase tracking-widest text-slate-300">Healthcare CoE</p>
            <h1 className="text-xl font-semibold">PACS site validator</h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="rounded bg-white/10 px-3 py-2 text-sm"
            onClick={() => setDark((value) => !value)}
          >
            {dark ? "Light mode" : "Dark mode"}
          </button>
          <button type="button" className="rounded bg-white/10 px-3 py-2 text-sm" onClick={() => void onFinish()}>
            Finish and wipe
          </button>
        </div>
      </header>
      <main className="grid gap-6 p-6 lg:grid-cols-[26rem_1fr]">
        <form
          className="space-y-5"
          onSubmit={(event) => {
            event.preventDefault();
            void onRun();
          }}
        >
          <label className="label">
            <span className="inline-flex items-center">
              Site name
              <HelpTip text={HELP.siteName} />
            </span>
            <input
              className="field"
              value={siteName}
              placeholder="Memorial Hospital reading room — Austin"
              onChange={(event) => setSiteName(event.target.value)}
            />
          </label>

          <fieldset className="space-y-3">
            <legend className="legend inline-flex items-center">
              PACS products
              <HelpTip text={HELP.products} />
            </legend>
            <div className="space-y-2">
              {PRODUCTS.map((product) => {
                const checked = selected.includes(product.id);
                return (
                  <label
                    key={product.id}
                    className={`flex items-start gap-3 rounded border border-panel-border bg-panel px-3 py-2 ${product.ready ? "" : "opacity-60"}`}
                  >
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={checked}
                      disabled={!product.ready}
                      onChange={() => toggleProduct(product.id)}
                    />
                    <span>
                      <span className="block text-sm font-medium">
                        {product.name}
                        {!product.ready ? <span className="ml-2 text-xs text-muted">Coming soon</span> : null}
                      </span>
                      <span className="text-xs text-muted">{product.summary}</span>
                    </span>
                  </label>
                );
              })}
            </div>

            {selected.includes("visage") ? (
              <div className="space-y-3 rounded border border-panel-border bg-panel p-3">
                <p className="text-sm font-medium">Visage parameters</p>
                <label className="label">
                  <span className="inline-flex items-center">
                    Number of render servers
                    <HelpTip text={HELP.visageRenders} />
                  </span>
                  <input
                    className="field"
                    type="number"
                    min={1}
                    max={24}
                    value={renderCount}
                    onChange={(event) => setRenderCount(Math.max(1, Number(event.target.value) || 1))}
                  />
                </label>
                {visageHosts.map((host) => (
                  <div key={host.key} className="grid grid-cols-[1fr_5.5rem] gap-2">
                    <label className="label col-span-2">
                      <span className="inline-flex items-center">
                        {host.label} FQDN
                        {host.roleId === "backend" ? <HelpTip text={HELP.visageBackend} /> : null}
                      </span>
                      <input
                        className="field"
                        placeholder={
                          host.roleId === "backend"
                            ? "visage-backend.customer.com"
                            : "visage-render-1.customer.com"
                        }
                        value={host.fqdn}
                        onChange={(event) => updateHost(host.key, { fqdn: event.target.value })}
                      />
                    </label>
                    <label className="label col-span-2 sm:col-span-1">
                      Port
                      <input
                        className="field"
                        type="number"
                        value={host.port}
                        onChange={(event) => updateHost(host.key, { port: Number(event.target.value) || host.port })}
                      />
                    </label>
                  </div>
                ))}
              </div>
            ) : null}
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="legend">OneAPI</legend>
            <p className="text-xs text-muted">In-memory only. Finish and wipe clears the form and closes the app.</p>
            <label className="label">
              <span className="inline-flex items-center">
                Vanity domain
                <HelpTip text={HELP.vanity} />
              </span>
              <input className="field" placeholder="acmecorp" value={vanity} onChange={(event) => setVanity(event.target.value)} />
            </label>
            <label className="label">
              <span className="inline-flex items-center">
                Client id
                <HelpTip text={HELP.clientId} />
              </span>
              <input className="field" value={clientId} onChange={(event) => setClientId(event.target.value)} />
            </label>
            <label className="label">
              <span className="inline-flex items-center">
                Client secret
                <HelpTip text={HELP.clientSecret} />
              </span>
              <input
                className="field"
                type="password"
                autoComplete="off"
                value={clientSecret}
                onChange={(event) => setClientSecret(event.target.value)}
              />
            </label>
            <label className="label">
              <span className="inline-flex items-center">
                Customer id
                <HelpTip text={HELP.customerId} />
              </span>
              <input className="field" value={customerId} onChange={(event) => setCustomerId(event.target.value)} />
            </label>
            <label className="label">
              <span className="inline-flex items-center">
                Cloud
                <HelpTip text={HELP.cloud} />
              </span>
              <input
                className="field"
                placeholder="Leave blank for production"
                value={cloud}
                onChange={(event) => setCloud(event.target.value)}
              />
            </label>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="legend inline-flex items-center">
              Optional iperf3 throughput
              <HelpTip text={HELP.iperf} />
            </legend>
            <label className="flex items-start gap-2 text-sm">
              <input className="mt-1" type="checkbox" checked={iperfOn} onChange={(event) => setIperfOn(event.target.checked)} />
              <span>
                Include the optional iperf3 test
                <span className="mt-1 block text-xs text-muted">
                  Needs an iperf3 server beside the PACS system, reachable over ZPA. The check always runs a reverse download
                  from that server to this workstation.
                </span>
              </span>
            </label>
            {iperfOn ? (
              <>
                <label className="label">
                  <span className="inline-flex items-center">
                    iperf3 server FQDN
                    <HelpTip text={HELP.iperfHost} />
                  </span>
                  <input
                    className="field"
                    placeholder="iperf-pacs.customer.com"
                    value={iperfHost}
                    onChange={(event) => setIperfHost(event.target.value)}
                  />
                </label>
                <label className="label">
                  <span className="inline-flex items-center">
                    Port
                    <HelpTip text={HELP.iperfPort} />
                  </span>
                  <input className="field" value={iperfPort} onChange={(event) => setIperfPort(event.target.value)} />
                </label>
              </>
            ) : null}
          </fieldset>

          <button type="submit" className="rounded bg-sea px-4 py-2 text-white disabled:opacity-50" disabled={running}>
            {running ? "Running…" : "Run checks"}
          </button>
          {error ? <p className="text-sm text-rose-400">{error}</p> : null}
        </form>

        <section className="space-y-4">
          {report ? (
            <>
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">
                  {report.siteName}{" "}
                  <span className={`ml-2 rounded px-2 py-1 text-sm ${STATUS_CLASS[report.overall]}`}>{report.overall}</span>
                </h2>
                <p className="text-sm text-muted">{report.hostname}</p>
              </div>
              <div className="space-y-3">
                {report.checks.map((item, index) => (
                  <article key={`${item.id}-${index}`} className="rounded border border-panel-border bg-panel p-3">
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="font-medium">{item.title}</h3>
                      <span className={`rounded px-2 py-0.5 text-xs uppercase ${STATUS_CLASS[item.status]}`}>{item.status}</span>
                    </div>
                    <p className="mt-1 text-sm">{item.summary}</p>
                    {item.evidence.length > 0 ? (
                      <details className="mt-2 text-xs text-muted">
                        <summary>Evidence</summary>
                        <ul className="mt-1 space-y-1 font-mono">
                          {item.evidence.map((line, evidenceIndex) => (
                            <li key={`${evidenceIndex}-${line}`}>{line}</li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                  </article>
                ))}
              </div>
              {report.paths.map((path) => (
                <HopTable key={path.target} path={path} />
              ))}
              <div className="flex flex-wrap items-center gap-3 text-sm">
                {["json", "markdown", "html", "pdf"].map((format) => (
                  <label key={format} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={formats.includes(format)}
                      onChange={(event) =>
                        setFormats((current) =>
                          event.target.checked ? [...current, format] : current.filter((item) => item !== format),
                        )
                      }
                    />
                    {format.toUpperCase()}
                  </label>
                ))}
                <button type="button" className="rounded border border-panel-border px-3 py-1" onClick={() => void onExport()}>
                  Export
                </button>
                {error ? <p className="basis-full text-sm text-rose-400">{error}</p> : null}
              </div>
            </>
          ) : (
            <p className="text-muted">
              Results appear here. Local ZCC checks run on this machine. API checks run when OneAPI fields are filled in.
            </p>
          )}
        </section>
      </main>
    </div>
  );
}

function HopTable({ path }: { path: PathView }) {
  return (
    <div className="overflow-x-auto rounded border border-panel-border bg-panel">
      <h3 className="px-3 py-2 font-medium">Path to {path.target}</h3>
      <table className="w-full text-left text-sm">
        <thead className="text-xs uppercase text-muted">
          <tr>
            <th className="px-3 py-2">Hop</th>
            <th className="px-3 py-2">Address</th>
            <th className="px-3 py-2">Class</th>
            <th className="px-3 py-2">Latency ms</th>
            <th className="px-3 py-2">Loss %</th>
          </tr>
        </thead>
        <tbody>
          {path.hops.map((hop) => (
            <tr key={hop.hop} className="border-t border-panel-border">
              <td className="px-3 py-1">{hop.hop}</td>
              <td className="px-3 py-1 font-mono">{hop.address}</td>
              <td className="px-3 py-1">{hop.kind}</td>
              <td className="px-3 py-1">{hop.latencyMs ?? ""}</td>
              <td className="px-3 py-1">{hop.lossPct ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
