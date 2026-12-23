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

The source lives in the private repository [frbird/pacs-site-validator](https://github.com/frbird/pacs-site-validator). Download and clone access require a GitHub account that can read that repository.

## Quick start

1. Download the latest package for the workstation from [GitHub Releases](https://github.com/frbird/pacs-site-validator/releases/latest).
2. Open the application on the workstation you are validating.
3. Enter the site, Visage hosts, and OneAPI details, then select **Run checks**.
4. Export the report, then select **Finish and wipe**.

The current release is `v0.2.0`. A merge to `main` that changes application code publishes the next minor version and moves the latest release. Documentation-only merges leave the current release in place.

## Before you start

You need:

- The workstation to validate, with Zscaler Client Connector installed and signed in to the customer tenant.
- The Visage render server hostnames and ports. The default render port is TCP 6100.
- The Visage backend hostname and port. The default backend port is TCP 443.
- A OneAPI client for the customer tenant, created in ZIdentity, with read access to ZDX and ZPA. Have the vanity domain, client ID, client secret, and ZPA customer ID ready.
- ZDX Advanced or Advanced Plus if you want the ZDX device, probe, and cloud path results. ZDX Standard does not provide those APIs.
- A ZDX cloud path probe for each PACS hostname and port, assigned to this workstation. The tool matches probes by hostname and port.
- For the optional throughput test, an iperf3 3.21 server on the same network as the PACS servers and published through ZPA.

The desktop application takes these values from the form. It does not read a `.env` file.

## Get the application

Use a built package on a customer workstation. Keep `./run` and `run.cmd` on a development machine, because those scripts install toolchains and compile the app.

Download the package that matches the workstation:

| Workstation | Download |
| --- | --- |
| macOS Apple Silicon | The `.dmg` named `*_aarch64.dmg` |
| Windows x64 | The `.exe` installer or the `.msi` |

The published Mac package is Apple Silicon. Build from source on an Intel Mac.

The builds are unsigned. macOS Gatekeeper or Windows SmartScreen may warn when the application is opened for the first time. Allow the application to open, then continue.

On a Mac, open the `.dmg` and copy **PACS Site Validator** to Applications or to a folder on the workstation. On Windows, run the installer. The application runs as a desktop window and leaves no service behind.

### Throughput client

The Apple Silicon package includes the iperf 3.21 client used by the optional throughput test.

The Windows package uses iperf 3.21 already on `PATH`. Confirm that `iperf3 --version` reports `3.21` on the workstation before you enable the throughput test. Other checks still run when that client is missing.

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

- **ZDX returned 403 Not authorized.** The tenant is usually on ZDX Standard. Device, probe, and path data require ZDX Advanced or Advanced Plus. Client Connector can still show ZDX as enabled.
- **ZDX did not list this machine.** Confirm that ZDX is enabled for this workstation and that the device has reported to ZDX.
- **No ZDX probe for a hostname and port.** Confirm that a cloud path probe targets that exact hostname and port and is assigned to this workstation.
- **Dedicated App Connectors fails because the group is shared.** The connector group also serves other applications. The App Connector status check is then skipped.
- **iperf3 reports that the control socket closed unexpectedly.** iperf3 accepts one client at a time. Confirm that another test is idle on the server, then run the checks again.
- **The throughput test cannot start on Windows.** Confirm that iperf 3.21 is on `PATH`.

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

Select **Finish and wipe** when you are done. It clears the form, removes the iperf3 copy that the application placed on the workstation for the test, and closes the application.

OneAPI credentials stay in memory while the application is open. They are discarded when the application closes. Reports you exported remain where you saved them. An iperf3 3.21 installation that was already on the workstation stays in place.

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

On a Mac, `npm run fetch-iperf` builds the iperf 3.21 client if it is missing. That script builds for the Mac you run it on, so an Intel Mac produces `darwin-x64`.

For a Windows package that can stage the throughput client, place the Cygwin iperf 3.21 `iperf3.exe` and its `cyg*.dll` files in `src-tauri/resources/iperf/windows-x64/` before you build.

Run the tests with:

```bash
npm test
```

## Continuous integration and releases

Pull requests and pushes to `main` run these checks when application code, tests, or workflow files change:

- A check that no `.env` file is tracked
- `npm test` and `npm run build`
- `cargo check` on macOS and Windows

A documentation-only change, such as an edit to `README.md`, skips those checks.

A push to `main` that changes application code then builds the Mac and Windows packages, publishes a GitHub release, and moves the `latest` tag to that commit. Release versions increment the minor number, starting from `v0.1.0`. Documentation-only pushes skip the package build and leave the current release unchanged.

## Lab Visage endpoints

The lab mock in `k8s/visage-mock.yaml` listens on `pacs-test.castletx.net`:

| Role | Hostname | Port |
| --- | --- | --- |
| Render server | `pacs-test.castletx.net` | 6100 |
| Backend server | `pacs-test.castletx.net` | 443 |

To recreate the mock, apply `k8s/visage-mock.yaml` to the lab cluster. The scripts `k8s/provision-zpa-pacs-test.py` and `k8s/provision-zpa-pacs-test-server.py` recreate the related ZPA objects.
