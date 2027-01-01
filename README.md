# PACS site validator

The PACS site validator checks whether a reading workstation is ready for a Visage go-live over Zscaler Private Access. Run it on the Windows or Mac workstation where Zscaler Client Connector is signed in.

It reports on:

- Zscaler Client Connector installation, the ZPA tunnel protocol, tunnel errors in recent logs, and the ZPA brokers in use
- Whether ZDX knows this workstation, and whether each PACS hostname and port has a ZDX cloud path probe
- TCP connect latency to each Visage server
- The ZDX cloud path to each Visage server, including hop latency and loss
- Whether the ZPA App Connector group serving the PACS applications is dedicated to them, and whether those connectors are online
- An optional iperf3 download from an iperf3 server beside the PACS system, carried over ZPA

Visage is supported. Fuji Synapse and Sectra are listed in the app as coming soon.

Source and release packages are published at [frbird/pacs-site-validator](https://github.com/frbird/pacs-site-validator).

## Quick start

1. Download the latest package for the workstation from [GitHub Releases](https://github.com/frbird/pacs-site-validator/releases/latest).
2. Open the application on the workstation you are validating.
3. Enter the site, Visage hosts, and OneAPI details, then select **Run checks**.
4. Export the report, then select **Finish and wipe**.

That download link always points at the current release. A merge to `main` that changes application code publishes the next patch version. Documentation-only merges leave the current release in place.

## Before you start

You need:

- The workstation to validate, with Zscaler Client Connector installed and signed in to the customer tenant.
- The Visage render server hostnames and ports. The default render port is TCP 6100.
- The Visage backend hostname and port. The default backend port is TCP 443.
- A OneAPI client for the customer tenant, created in ZIdentity, with read access to ZDX and ZPA. Have the vanity domain, client ID, client secret, and ZPA customer ID ready.
- ZDX Advanced or Advanced Plus if you want the ZDX device, probe, and cloud path results. ZDX Standard does not provide those APIs.
- A ZDX cloud path probe for each PACS hostname and port, assigned to this workstation. The tool matches probes by hostname and port.
- For the optional throughput test, iperf3 3.21 on the workstation `PATH`, and an iperf3 3.21 server on the same network as the PACS servers and published through ZPA.

## Get the application

Use a built package on a customer workstation. Keep `./run` and `run.cmd` on a development machine, because those scripts install toolchains and compile the app.

Download the package that matches the workstation:

| Workstation | Download |
| --- | --- |
| macOS Apple Silicon | The `.dmg` named `*_aarch64.dmg` |
| Windows x64 | The `.exe` installer or the `.msi` |

The published Mac package is Apple Silicon. Build from source on an Intel Mac.

The builds are unsigned. macOS Gatekeeper or Windows SmartScreen may warn when the application is opened for the first time. Allow the application to open, then continue.

Each release includes a `SHA256SUMS` file with the SHA-256 hash of every package. Download that file with the package and check the hash before you open the installer. If you downloaded only one package, hash that file and compare it with the matching line in `SHA256SUMS`.

On a Mac:

```bash
shasum -a 256 PACS.Site.Validator_aarch64.dmg
```

On Windows PowerShell:

```powershell
Get-FileHash .\PACS.Site.Validator_x64-setup.exe -Algorithm SHA256
```

Use the actual downloaded file name in those commands. If every package from the release is in the same folder as `SHA256SUMS`, a Mac can also run `shasum -a 256 -c SHA256SUMS`.

On a Mac, open the `.dmg` and copy **PACS Site Validator** to Applications or to a folder on the workstation. On Windows, run the installer. The application runs as a desktop window and leaves no service behind.

### Throughput client

The optional throughput test uses iperf3 3.21 already installed on the workstation. Confirm that `iperf3 --version` reports `3.21` before you enable the test. Other checks still run when that client is missing.

## Run a validation

1. Enter the **Site name**, for example `Memorial Hospital reading room — Austin`. This name appears in the exported report.
2. Under **PACS products**, select **Visage**.
3. Enter the number of render servers, then the hostname and port of each render server and of the backend server.
4. Enter the OneAPI details:
   - **Vanity domain**: the tenant name only. For `https://acmecorp.zslogin.net`, enter `acmecorp`.
   - **Client id** and **Client secret**: from the OneAPI client in ZIdentity.
   - **Customer id**: the ZPA customer ID. The App Connector checks need it.
   - **Cloud**: leave blank for production. Enter `beta` only for a tenant on the beta ZIdentity environment.
5. To measure throughput, select **Include the optional iperf3 test** and enter the ZPA hostname and port of the iperf3 server. The default port is 5201.
6. Select **Run checks**.

If the OneAPI fields are empty, the local Client Connector checks and latency checks still run. The ZDX and App Connector checks are marked **Skipped**.

Each field has a help icon with a short description.

## Read the results

Each check is marked **Pass**, **Warn**, **Fail**, **Unknown**, or **Skipped**. Open **Evidence** under a check to see the details behind its result. The overall result is shown beside the site name.

| Check | What it tells you |
| --- | --- |
| Installed ZCC version | Whether Client Connector is installed, and which version. |
| ZPA tunnel type | The latest ZPA tunnel protocol recorded in the Client Connector logs, such as TLS. |
| ZCC log issues | Whether recent logs contain handshake, broker, or tunnel-service failures. |
| ZPA brokers in use | Which ZPA brokers the client connected to. |
| ZDX enabled | Whether ZDX lists this workstation. The match uses the workstation's hardware serial number, then its hostname. |
| ZDX monitors the PACS applications | Whether every PACS hostname and port has a ZDX cloud path probe. |
| Latency to each server | Median TCP connection time from 10 samples. Under 35 ms passes. From 35 ms through 45 ms warns. Above 45 ms fails. |
| Path to each server | The hops recorded by the ZDX cloud path probe. The hop table shows address, class, latency, and loss. |
| App Connector edge hops | How many hops separate the App Connector from the nearest public address on that path. |
| Dedicated App Connectors | Whether the connector group for the PACS applications serves only those applications. A group shared with other applications fails. Three or more connectors meet the count guidance, two warns, and fewer fails. |
| App Connector status | Whether the connectors in a dedicated group are enabled and authenticated. This check is skipped when the group is shared. The ZPA API does not report allocated vCPU or memory, so the 8 vCPU and 16 GB sizing guidance is left unverified. |
| iperf3 download | Download throughput from the iperf3 server to the workstation over ZPA, for 60 seconds. |

iperf3 download results use these bands:

| Throughput | Result |
| --- | --- |
| Under 150 Mbps | Fail |
| 150 Mbps to under 300 Mbps | Warn, under the 300 Mbps tomography floor |
| 300 Mbps to under 500 Mbps | Pass, at or above 300 Mbps and under the 500 Mbps planning target |
| 500 Mbps or more | Pass |

### Common results that need a closer look

- **ZDX returned 403 Not authorized.** The tenant is may be on ZDX Standard. Device, probe, and path data require ZDX Advanced or Advanced Plus. Client Connector can still show ZDX as enabled.
- **ZDX did not list this machine.** Confirm that ZDX is enabled for this workstation and that the device has reported to ZDX.
- **No ZDX probe for a hostname and port.** Confirm that a cloud path probe targets that exact hostname and port and is assigned to this workstation.
- **Dedicated App Connectors fails because the group is shared.** The connector group also serves other applications. The App Connector status check is then skipped.
- **iperf3 reports that the control socket closed unexpectedly.** iperf3 accepts one client at a time. Confirm that another test is idle on the server, then run the checks again.
- **The throughput test cannot start.** Confirm that iperf 3.21 is on `PATH`.

## Export the report

After the checks finish, select the formats you want and select **Export**. Choose where to save each file.

| Format | Use |
| --- | --- |
| HTML | Branded report to open in a browser and share with the customer |
| PDF | Branded report with the same layout as the HTML report |
| Markdown | Text report for notes or tickets |
| JSON | Structured results for further analysis |

Exported reports omit the OneAPI client secret.

## Finish the visit

Select **Finish and wipe** when you are done. It clears the form and closes the application.

OneAPI credentials stay in memory while the application is open. They are discarded when the application closes. Reports you exported remain where you saved them.

## Building from source

Building requires Node.js 22 and a network connection. The launch script installs npm packages and Rust when they are missing.

From this folder:

```bash
./run
```

On Windows:

```bat
run.cmd
```

The script starts the application in development mode.

To compile a local package:

```bash
./run --build
```

On Windows:

```bat
run.cmd --build
```

The build is written under `src-tauri/target/release/bundle/`:

| Platform | Output |
| --- | --- |
| macOS | `PACS Site Validator.app` and a `.dmg` |
| Windows | `.msi` and `.exe` installers |

Run the tests with:

```bash
npm test
```

## Security

Report vulnerabilities privately with GitHub private vulnerability reporting.
See [SECURITY.md](SECURITY.md). Do not open a public issue for a security
problem.
## License

The source code is available under the [MIT License](LICENSE). Zscaler names
and logos are trademarks of Zscaler, Inc. and are not covered by that
license. See [NOTICE](NOTICE).

