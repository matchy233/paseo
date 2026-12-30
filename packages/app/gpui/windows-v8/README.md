# Rebuild the Windows x64 V8 SDK

Normal GPUI builds use [prepare.mjs](./prepare.mjs) to fetch and verify the
[published SDK](https://github.com/matchy233/paseo/releases/tag/gpui-v8-sdk-14.6.202.34-node.40-win32-x64).
Use this procedure to rebuild V8 14.6.202.34-node.40 from the sources bundled with Node.js.

1. Extract [Node.js v26.13.1](https://nodejs.org/dist/v26.13.1/node-v26.13.1.tar.xz)
   into a fresh, writable directory next to the Paseo checkout. Use a short path
   without spaces. The source archive's SHA-256 is
   `a7f6204ff63b6a2cd274d48903285abb86ed53a99070e532d4c2fd787457d9e6`.
2. Open an x64 Developer PowerShell for Visual Studio 2022 with the C++ tools
   and Windows SDK installed. Put Python 3.14, Ninja, and the Chromium LLVM 23
   tools (`clang-cl` and `lld-link`) on `PATH`.
3. From the Paseo checkout root, select a new filename for the output archive and run

   ```powershell
   python packages/app/gpui/windows-v8/build-sdk.py ..\node-v26.13.1 v8-win32-x64.zip
   ```

The script writes `win-tools.gypi` and generates Ninja rules in the Node.js
source tree. It builds V8 and ICU, links `v8.dll`, and packages the DLL, its
import library, public headers, and both licenses. It prints the archive SHA-256.
A new link can change the digest. Validate the SDK with GPUI before publishing
a new archive or changing the download pin.
