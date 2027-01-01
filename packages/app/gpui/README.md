# Experimental GPUI client

Run Paseo's React Native app in a native GPUI window on Linux, macOS, or [Windows x64](#build-a-windows-x64-test-copy). Electron remains the desktop build.

## Nightly experimental downloads

Tester builds (`Paseo-GPUI-NATIVE-EXPERIMENTAL-*`) ship in each [Paseo Nightly prerelease](https://github.com/getpaseo/paseo/releases). See the [Nightly release notes](../../../docs/release.md#nightly) for asset names.

Upstream builds require macOS 15+ on Apple silicon or Linux x64 with Vulkan.

The fork publishes [unofficial Windows x64 prereleases](https://github.com/matchy233/paseo/releases). It checks hourly for a Nightly with a macOS GPUI image and checksums. The fork keeps its Windows changes and workflows. A sync conflict or failed build stops publication.

All builds require a separately running Paseo daemon. Connect directly or paste a pairing link (there is no QR scanning). Updates are manual.

## Run it

From a [development setup](../../../docs/development.md), with a compatible daemon already running:

```sh
npm ci
npm run build:server
npm run gpui:install
EXPO_PUBLIC_LOCAL_DAEMON=localhost:6768 npm run dev:gpui
```

The launcher uses V8 on macOS, Linux, and Windows. The daemon address is fixed at bundle time. There is no Fast Refresh, so restart after editing. `npm run build:gpui` builds without opening a window.

You also need Rust stable (rustup), CMake, Ninja, Clang, and libclang. On Linux, install the X11/Wayland development libraries, Vulkan, `libxkbcommon-x11-dev`, and ALSA headers (`libasound2-dev` or `alsa-lib-devel`). The first build downloads dependencies and takes several GB of disk.

To build against a local [react-native-gpui](https://github.com/getpaseo/react-native-gpui) checkout, run `npm run gpui:install -- --local /path/to/react-native-gpui`, then rebuild. Re-run it after each fork edit. Plain `npm run gpui:install` restores the release packages.

## Build a Windows x64 test copy

Use the MSVC Rust toolchain, Visual Studio's C++ build tools and a Windows SDK.
Put CMake and Ninja on `PATH` and point `LIBCLANG_PATH` at the directory containing
`libclang.dll`. The terminal's code generator needs permission to create directory
symlinks. Keep the checkout and Cargo target paths short. From PowerShell at
the repository root, after `npm ci`:

```powershell
npm run build:app-deps
npm run gpui:install
npm run build:gpui -- --release --locked
node packages/app/gpui/package-windows.mjs
```

The packager writes `Paseo-GPUI-Windows-x64.zip` and `SHA256SUMS-Windows-x64.txt`
to `.artifacts/gpui/windows/`. Extract the whole archive and run `Paseo-GPUI.exe`
with the x64 Visual C++ runtime installed. Keep the assets and DLLs next to it.
The Windows build downloads the x64 V8 SDK and checks its SHA-256 during `npm run gpui:install`.
The SDK supplies the headers, import library, and `v8.dll`. The build uses the V8 bridge
from the pinned GPUI package and adapts its disk cache to Windows file APIs.
Keep `v8.dll` and `jsi.dll` in the ZIP. V8 runs the app bundle, and Worklets uses a
secondary V8 runtime for gestures and animations.

Windows stores the replica under `%LOCALAPPDATA%\paseo-gpui`. Without `TZ`, Windows falls back to UTC.

## Build a macOS test DMG

On Apple silicon with Xcode, from the repository root, after `npm run gpui:install`:

```sh
gpui_repo_root="$PWD"
cd packages/app/gpui
MACOSX_DEPLOYMENT_TARGET=15.0 NODE_OPTIONS=--max-old-space-size=6144 CARGO_BUILD_JOBS=4 \
  CARGO_TARGET_DIR="$gpui_repo_root/.artifacts/gpui/macos/target" \
  PASEO_RENDERER=gpui EXPO_PUBLIC_LOCAL_DAEMON=localhost:6767 \
  node node_modules/react-native/cli.js package-desktop \
    --target app,dmg --out "$gpui_repo_root/.artifacts/gpui/macos/dist"
```

- Use this CLI entry point. The standalone GPUI CLI rejects `package-desktop`.
- Keep one absolute `CARGO_TARGET_DIR`, because compilation and packaging default to different ones.
- Metro needs more than Node's default heap.
- Keep `MACOSX_DEPLOYMENT_TARGET` equal to the version in `desktop/desktop.json`.
- Keep Cargo's debug-symbol symlink when rebuilding. The packager copies its contents.

The CLI does not apply `infoPlist` from `desktop/desktop.json`, so macOS refuses the microphone without asking. Copy the app out of the DMG, then from the repository root merge the keys, re-sign and verify:

```sh
node scripts/gpui.mjs apply-macos-info-plist --adhoc-resign "<path to Paseo GPUI.app>"
node packages/app/gpui/verify-macos-package.mjs "<path to Paseo GPUI.app>"
```

The app is ad-hoc signed and not notarized. A launch with SIP disabled does not test library validation, so accept a build for distribution only on a Mac with SIP enabled. Over SSH, GPUI waits for a display until a remote desktop session is active.

## Rules for working on this target

- **Change the app as little as possible.** Add what GPUI needs in GPUI code. Do not edit shared app code to make GPUI work.
- **Select GPUI code with `.gpui.ts` / `.gpui.tsx` files.** Metro resolves them for this target only. `adapters/` holds package-level redirects. Add missing web globals in `adapters/web-globals.js`, not behind a platform check in shared code.
- **Fill the branches where it matters.** Give a missing piece a GPUI implementation behind the interface the app already uses. For terminal behavior, match [terminals](../../../docs/terminal.md).
- **Fix the renderer, not the React code.** When only GPUI looks or behaves wrong, the defect is in [react-native-gpui](https://github.com/getpaseo/react-native-gpui).

## Native tests

Build with the driver, launch the app on an isolated display against a daemon with a workspace, then point the test at the printed `RN_GPUI_TEST_DRIVER_PORT`:

```sh
EXPO_PUBLIC_LOCAL_DAEMON=localhost:6768 npm run build:gpui -- --features test-driver,visual-capture
RN_GPUI_TEST_DRIVER=1 RN_GPUI_TEST_DRIVER_TOKEN=local-test \
  RN_GPUI_DEV_MODE=0 RN_GPUI_BUNDLE="$PWD/.artifacts/gpui/paseo.bundle" \
  RN_GPUI_ASSETS_DIR="$PWD/.artifacts/gpui/assets/assets" \
  xvfb-run -a -s '-screen 0 2560x1600x24' \
  packages/app/gpui/desktop/target/debug/react-native-gpui-paseo-gpui

PASEO_GPUI_TEST_URL=ws://127.0.0.1:PORT PASEO_GPUI_TEST_TOKEN=local-test \
  npx vitest run packages/app/gpui/native.test.ts --bail=1
```

Tests skip without their environment variables, and each test file's header or source names the rest. `PASEO_GPUI_TEST_ALLOW_SEND=1` sends a real message to the first workspace, so use a disposable one.
