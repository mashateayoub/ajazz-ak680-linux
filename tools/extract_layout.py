#!/usr/bin/env python3
"""Generate the AK680 MAX device description for the web app.

Reads the official AJAZZ driver UI bundle (from your own installer) and writes
web/src/lib/ajazz/devices/ak680max.json:

  * layout  - key rows in hmkconf's KLE-like format; each key's `key` is its
              firmware matrix index (0..127)
  * matrix  - default keycode per matrix slot (4 bytes, packed big-endian)

The data comes from the vendor's AK680 MAX classes in driver v2.1.87:
`Bj` (visual layout: key name, HID usage, pixel box) and `Awa` (default
matrix of the class `Ywa`, firmware "ry5088_sg9005_8k_1k_002").

usage: extract_layout.py MAIN_JS OUT_JSON
"""
import json
import re
import sys

UNIT_PX = 48      # vendor key pitch (32 px key + 16 px gap)
GAP_PX = 16


def grab(src: str, anchor: str) -> str:
    """Return the balanced [...] or {...} literal that starts at `anchor`'s last char."""
    i = src.index(anchor) + len(anchor) - 1
    depth = 0
    for j in range(i, len(src)):
        c = src[j]
        if c in "[{":
            depth += 1
        elif c in "]}":
            depth -= 1
            if depth == 0:
                return src[i:j + 1]
    raise ValueError(f"unbalanced literal at {anchor!r}")


def js_object(lit: str):
    return json.loads(re.sub(r"([{,])([A-Za-z_]\w*):", r'\1"\2":', lit))


def quarter(v: float) -> float:
    return round(v * 4) / 4


def main(src_path: str, out_path: str) -> None:
    src = open(src_path, encoding="utf-8", errors="replace").read()
    # sanity: the class must still use these tables
    if not re.search(r'Ywa=function\(e\).{0,800}"defaultMatrix",Awa\)', src, re.S):
        sys.exit("unexpected driver bundle: AK680 MAX class (Ywa/Awa) not found; "
                 "this tool supports the v2.1.87 driver only")
    visual = js_object(grab(src, "Bj={"))["layout"]
    matrix = json.loads(grab(src, ",Awa=["))
    if len(matrix) != 512 or len(visual) != 68:
        sys.exit(f"unexpected table sizes: matrix {len(matrix)} bytes, layout {len(visual)} keys")

    codes = [int.from_bytes(bytes(matrix[i:i + 4]), "big") for i in range(0, 512, 4)]

    def index_of(value: int) -> int:
        # layout values are HID usages, or the packed keycode for special keys (Fn)
        code = value if value > 0xFFFF else (value << 8)
        try:
            return codes.index(code)
        except ValueError:
            sys.exit(f"layout key {value} not in the default matrix")

    rows: dict[int, list] = {}
    x0 = min(k["x"] for k in visual)
    for k in visual:
        rows.setdefault(-k["y"], []).append(k)

    keymap = []
    labels = {}
    for _, row in sorted(rows.items()):
        cursor = 0.0
        out = []
        for k in sorted(row, key=lambda k: k["x"]):
            x = quarter((k["x"] - x0) / UNIT_PX)
            w = quarter((k["w"] + GAP_PX) / UNIT_PX)
            idx = index_of(k["value"])
            item = {"key": idx}
            if x != cursor:
                item["x"] = x - cursor
            if w != 1:
                item["w"] = w
            out.append(item)
            labels[idx] = k["keyName"].replace("\n", " ")
            cursor = x + w
        keymap.append(out)

    data = {
        "name": "AK680 MAX",
        "deviceIds": [2336, 2343],
        "vendorId": 0x3151,
        "productIds": {"dongle": 0x5026, "wired": [0x502D, 0x502F]},
        "travel": {"max": 3.5, "changeMax": 3.4, "step": 0.02,
                   "deadZoneMax": 1.0, "deadZoneStep": 0.02,
                   "rtMin": 0.01, "rtMax": 2.0},
        "layout": {"labels": [], "keymap": keymap},
        "keyNames": {str(k): v for k, v in sorted(labels.items())},
        "defaultMatrix": codes,
    }
    with open(out_path, "w") as f:
        json.dump(data, f, indent=1)
        f.write("\n")
    print(f"wrote {out_path}: {len(labels)} keys in {len(keymap)} rows")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
