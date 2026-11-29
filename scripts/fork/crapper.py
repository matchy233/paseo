#!/usr/bin/env python3
"""Score changed TypeScript files with crapper, running only their sibling tests.

crapper's own vitest run covers the whole project, which CLAUDE.md forbids. This script runs
`vitest --coverage` per package on the tests next to each source file, then has crapper read
the LCOV reports.

    python scripts/fork/crapper.py                      # files changed since upstream/main
    python scripts/fork/crapper.py --base matchy        # files changed since another ref
    python scripts/fork/crapper.py packages/app/src/utils/foo.ts
"""

import argparse
import shutil
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

SKIP_MARKERS = (".test.", ".spec.", ".d.ts", ".stories.", "generated", "e2e", "test-utils")


def git(*args: str) -> str:
    return subprocess.check_output(["git", *args], text=True).strip()


ROOT = Path(git("rev-parse", "--show-toplevel"))


def crapper_command() -> list[str]:
    tool = Path.home() / ".agents" / "tools" / "unclebob" / "crapper"
    windows_python = tool / ".venv" / "Scripts" / "python.exe"
    if windows_python.exists():
        return [str(windows_python), "-m", "crapper"]
    return [str(tool / "crapper")]


def changed_files(base: str) -> list[str]:
    merge_base = git("merge-base", "HEAD", base)
    tracked = git("diff", "--name-only", "--diff-filter=AM", merge_base).splitlines()
    untracked = git("ls-files", "--others", "--exclude-standard").splitlines()
    return sorted({*tracked, *untracked})


def is_scorable(path: str) -> bool:
    parts = path.split("/")
    return (
        len(parts) > 3
        and parts[0] == "packages"
        and parts[2] == "src"
        and path.endswith((".ts", ".tsx"))
        and not any(marker in path for marker in SKIP_MARKERS)
    )


def sibling_test(path: str) -> str | None:
    stem = path.rsplit(".", 1)[0]
    for suffix in (".test.ts", ".test.tsx"):
        if (ROOT / f"{stem}{suffix}").exists():
            return f"{stem}{suffix}"
    return None


def run_package(package: str, pairs: list[tuple[str, str]]) -> int:
    prefix = f"packages/{package}/"
    command = ["npx", "vitest", "run", "--coverage", "--coverage.reporter=lcov"]
    command.append(f"--coverage.reportsDirectory=../../coverage/{package}")
    for source, _ in pairs:
        command.append(f"--coverage.include={source.removeprefix(prefix)}")
    for test in sorted({test for _, test in pairs}):
        command.append(test.removeprefix(prefix))
    print(f"\n== {package}: {len(pairs)} file(s)", flush=True)
    return subprocess.run(command, cwd=ROOT / prefix, shell=sys.platform == "win32").returncode


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    parser.add_argument("files", nargs="*", help="Repo-root-relative source files. Default: changed files.")
    parser.add_argument("--base", default="upstream/main", help="Ref to diff against (default: %(default)s).")
    args = parser.parse_args()

    candidates = args.files or changed_files(args.base)
    sources = [path for path in candidates if is_scorable(path)]
    with_tests: dict[str, list[tuple[str, str]]] = defaultdict(list)
    untested = []
    for source in sources:
        test = sibling_test(source)
        if test:
            with_tests[source.split("/")[1]].append((source, test))
        else:
            untested.append(source)

    if untested:
        print(f"No sibling test, not scored ({len(untested)}):")
        print("\n".join(f"  {path}" for path in untested))
    if not with_tests:
        print("Nothing to score.")
        return 0

    shutil.rmtree(ROOT / "coverage", ignore_errors=True)
    shutil.rmtree(ROOT / ".metrics", ignore_errors=True)
    for package, pairs in with_tests.items():
        if run_package(package, pairs) != 0:
            print(f"vitest failed in packages/{package}; no CRAP report.", file=sys.stderr)
            return 1

    scored = [source for pairs in with_tests.values() for source, _ in pairs]
    return subprocess.run(
        [*crapper_command(), "--root", str(ROOT), "--use-existing-coverage", *scored],
        cwd=ROOT,
    ).returncode


if __name__ == "__main__":
    sys.exit(main())
