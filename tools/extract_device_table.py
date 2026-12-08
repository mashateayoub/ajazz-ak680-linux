#!/usr/bin/env python3
"""Extract the embedded TOML device table from the vendor iot_driver.exe.

The Windows driver embeds a plain-text TOML document listing supported
VID/PID/usage/interface tuples (sections ``support``, ``boot``, ``vender``).
We reuse it verbatim so device support tracks whatever vendor version the
user installed.

usage: extract_device_table.py <iot_driver.exe> <out.toml>
"""

import sys


def extract(blob: bytes) -> str:
    anchor = blob.find(b"support = [")
    if anchor < 0:
        raise SystemExit("device table not found in driver binary")
    end = blob.find(b"]", blob.find(b"vender = [", anchor))
    if end < 0:
        raise SystemExit("device table truncated")
    text = blob[anchor:end + 1].decode("ascii")
    for section in ("support = [", "boot = [", "vender = ["):
        if section not in text:
            raise SystemExit(f"device table missing section {section!r}")
    return text + "\n"


def main() -> int:
    if len(sys.argv) != 3:
        print(__doc__.strip().splitlines()[-1], file=sys.stderr)
        return 2
    with open(sys.argv[1], "rb") as f:
        text = extract(f.read())
    with open(sys.argv[2], "w", encoding="ascii") as f:
        f.write(text)
    print(f"wrote {text.count('{')} device entries to {sys.argv[2]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
