# PACS site validator

Check a reading workstation before a Visage or other PACS go-live: ZCC, ZDX path, App Connectors, and an optional ZPA-only iperf3 download.

## Develop

```bash
cd site-validator
./run
```

On Windows, run `run.cmd` from the same folder. The script installs npm packages on first launch, puts Rust on `PATH` (a normal terminal often cannot see `cargo`), builds the Mac iperf 3.21 client if it is missing, and then starts the window. `npm run tauri dev` by itself fails with `cargo metadata: No such file or directory` when `~/.cargo/bin` is not on `PATH`.

Use `./run` only on your own lab or SE machine while iterating. Do not run it on a customer workstation — it installs toolchains and compiles in place.

## Field build (unsigned)

When the UI and checks look right, compile once and copy the binary to the SE laptop:

```bash
cd site-validator
./run --build
# or: npm run build:app
```

Artifacts land under `src-tauri/target/release/bundle/` (macOS `.app` / `.dmg`, Windows `.msi` / `.exe`). Signing and notarization are deferred; Gatekeeper or SmartScreen may warn on first open until a cert is available. That is still far quieter for EDR than shipping the Node/Rust launch script.

Launch the built app on the Windows or Mac machine where Zscaler Client Connector is signed in. It is not an installed service. OneAPI credentials stay in memory. **Finish and wipe** deletes the staged iperf3 copy and closes the window. An iperf3 that was already version 3.21 is left in place.

## Product notes

Select a PACS product under **PACS products**. Visage is ready: set the number of render servers, enter each render FQDN (default port 6100), and the backend FQDN (default port 443). Fuji Synapse and Sectra are listed as coming soon. The optional iperf3 check needs a customer iperf3 server beside the PACS system and always runs a reverse download over ZPA. Dark mode is the default; switch with **Light mode** in the header.

`npm run fetch-iperf` builds the official iperf 3.21 client for this Mac after checking the release checksum. A Windows package still needs the Cygwin 3.21 `iperf3.exe` and its `cyg*.dll` files in `src-tauri/resources/iperf/windows-x64/`.

## Lab mock Visage endpoints

`k8s/visage-mock.yaml` deploys a dual TCP listener on the Talos cluster (`pacs-test` namespace):

| Role | Port | LoadBalancer |
|---|---|---|
| Render | 6100 | `10.128.1.40` |
| Backend | 443 | `10.128.1.40` |

ZPA application segment **pacs-test Visage mock** publishes `pacs-test.castletx.net` on TCP 443 and 6100 to that LB via a static server group (HomeLab-ESX + Home-LBB-K8s). It sits in segment group **Home - Applications hosted in Lubbock**, which home users can already reach.

In the site validator use:

- Render server FQDN: `pacs-test.castletx.net` port `6100`
- Backend FQDN: `pacs-test.castletx.net` port `443`

Re-apply the mock with `kubectl apply -f site-validator/k8s/visage-mock.yaml`. Re-create the ZPA objects with `k8s/provision-zpa-pacs-test.py` and `k8s/provision-zpa-pacs-test-server.py` (run inside the Zscaler MCP image with the MCP env file).
