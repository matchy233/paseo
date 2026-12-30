"""Build the Windows x64 SDK for the GPUI V8 bridge from a Node.js source tree."""

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

NODE_VERSION = "26.13.1"
V8_LIBS = (
    "abseil",
    "highway",
    "simdutf",
    "v8_base_without_compiler",
    "v8_compiler",
    "v8_initializers",
    "v8_libbase",
    "v8_libplatform",
    "v8_snapshot",
    "v8_zlib",
)
ICU_LIBS = ("icui18n", "icuucx", "icudata")
WINDOWS_LIBS = [
    "advapi32",
    "dbghelp",
    "winmm",
    "ws2_32",
    "kernel32",
    "user32",
    "ole32",
    "bcrypt",
    "shell32",
    "shlwapi",
    "psapi",
    "userenv",
    "version",
    "iphlpapi",
    "ntdll",
]


def run(directory: Path, *args: str) -> None:
    subprocess.run(
        args, cwd=directory, check=True, creationflags=subprocess.CREATE_NO_WINDOW
    )


def configure(node: Path) -> None:
    version = (node / "src/node_version.h").read_text(encoding="utf-8")
    parts = re.findall(
        r"^#define NODE_(?:MAJOR|MINOR|PATCH)_VERSION\s+(\d+)", version, re.M
    )
    if ".".join(parts) != NODE_VERSION:
        raise ValueError(f"Expected Node.js {NODE_VERSION} sources")
    clang = shutil.which("clang-cl")
    if not clang:
        raise FileNotFoundError("clang-cl is missing from PATH")
    cc = Path(clang).with_suffix("").as_posix()
    settings = {
        "make_global_settings": [["CC", cc], ["CXX", cc]],
        "target_defaults": {
            "msvs_settings": {"VCCLCompilerTool": {"AdditionalOptions": ["/std:c++20"]}}
        },
    }
    tools = node / "win-tools.gypi"
    tools.write_text(json.dumps(settings), encoding="utf-8")
    run(
        node,
        sys.executable,
        "configure.py",
        "--ninja",
        "--shared",
        "--clang-cl=23.0.0",
        "--with-intl=full-icu",
        "--experimental-enable-pointer-compression",
        "--v8-disable-temporal-support",
        "--without-node-snapshot",
        "--without-sqlite",
        "--openssl-no-asm",
        "-I",
        str(tools),
    )


def windows_rules(node: Path, output: Path) -> None:
    build = node / "out/Release"
    main = (build / "build.ninja").read_text(encoding="utf-8")
    protocol = (node / "deps/v8/include/js_protocol.pdl").as_posix().replace(":", "$:")
    rules = {
        "v8_inspector_headers": "inspector",
        "run_torque": "torque",
        "v8_snapshot": "snapshot",
    }
    for target, name in rules.items():
        relative = rf"obj\tools\v8_gypfiles\{target}.ninja"
        source = (build / relative).read_text(encoding="utf-8")
        if name == "inspector":
            rule = source.replace(
                r'"deps\v8\include\js_protocol.pdl"', f'"protocol.path={protocol}"'
            )
        elif name == "torque":
            # Torque uses the input path to generate C++ include directives.
            rule = re.sub(r'"[^"\n]+\.tq"', lambda m: m[0].replace("\\", "/"), source)
        else:
            # clang-cl already embeds the assembly via embedded.cc.
            rule = "".join(
                line
                for line in source.splitlines(keepends=True)
                if "v8_snapshot.embedded_asm.obj $" not in line
            )
        if source == rule or f"subninja {relative}" not in main:
            raise ValueError(f"Unexpected Node.js build rules for {target}")
        filename = f"win-{name}.ninja"
        (output / filename).write_text(rule, encoding="utf-8")
        main = main.replace(f"subninja {relative}", f"subninja {filename}")
    (output / "win.ninja").write_text(main, encoding="utf-8")


def link(node: Path, dest: Path) -> None:
    objects = node / "out/Release/obj/tools"
    inputs = [objects / "v8_gypfiles" / f"{lib}.lib" for lib in V8_LIBS]
    inputs.extend(objects / "icu" / f"{lib}.lib" for lib in ICU_LIBS)
    run(
        dest,
        "lld-link.exe",
        "/nologo",
        "/DLL",
        "/OPT:REF",
        "/OPT:ICF",
        "/DYNAMICBASE",
        "/NXCOMPAT",
        "/OUT:v8.dll",
        "/IMPLIB:v8.lib",
        *(f"/WHOLEARCHIVE:{lib}" for lib in inputs),
        *(f"{lib}.lib" for lib in WINDOWS_LIBS),
    )


def package(node: Path, linked: Path, archive: Path) -> None:
    v8 = node / "deps/v8"
    files = {h.relative_to(v8).as_posix(): h for h in (v8 / "include").rglob("*.h")}
    files.update(
        {
            "LICENSE-Node.txt": node / "LICENSE",
            "LICENSE-V8.txt": v8 / "LICENSE",
            "v8.dll": linked / "v8.dll",
            "v8.lib": linked / "v8.lib",
        }
    )
    if "include/v8.h" not in files:
        raise FileNotFoundError("Missing public V8 headers")
    with ZipFile(archive, "x") as zipped:
        for name, source in sorted(files.items()):
            entry = ZipInfo(name)
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            zipped.writestr(
                entry, source.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=6
            )
    print(f"{hashlib.sha256(archive.read_bytes()).hexdigest()}  {archive.name}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("node_source", type=Path)
    parser.add_argument("output_zip", type=Path)
    args = parser.parse_args()
    node = args.node_source.resolve()
    build = node / "out/Release"
    configure(node)
    windows_rules(node, build)
    run(build, "ninja", "-f", "win.ninja", *V8_LIBS, *ICU_LIBS)
    with TemporaryDirectory() as scratch:
        link(node, Path(scratch))
        package(node, Path(scratch), args.output_zip)


if __name__ == "__main__":
    main()
