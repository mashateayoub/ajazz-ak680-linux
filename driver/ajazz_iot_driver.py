#!/usr/bin/env python3
"""
ajazz-iot-driver: a Linux replacement for the Windows-only ``iot_driver.exe``
that ships with the AJAZZ / Rongyuan ("Quantum Mechanical Kit") keyboard driver.

The vendor application is an Electron UI that talks gRPC-web to a local helper
on http://127.0.0.1:3814 (service ``driver.DriverGrpc``).  The helper is a thin
HID relay: the keyboard protocol itself lives in the UI's JavaScript.  This
module re-implements that helper on top of Linux ``/dev/hidraw*`` using only
the Python 3 standard library.

See docs/PROTOCOL.md for how each behaviour was recovered from the vendor binary.
"""

from __future__ import annotations

import argparse
import base64
import errno
import fcntl
import glob
import json
import logging
import os
import re
import select
import shutil
import socket
import struct
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LOG = logging.getLogger("ajazz-iot-driver")

DRIVER_VERSION = "v187"  # matches SDKVersion baked into the bundled UI (v2.1.87)

# --------------------------------------------------------------------------
# Minimal protobuf (proto3) codec
# --------------------------------------------------------------------------


def _varint(n: int) -> bytes:
    n &= (1 << 64) - 1  # negative int32/int64 -> 10-byte two's complement
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def _key(num: int, wt: int) -> bytes:
    return _varint((num << 3) | wt)


def pb_uint(num: int, v: int) -> bytes:
    return _key(num, 0) + _varint(v) if v else b""


def pb_bool(num: int, v: bool) -> bytes:
    return _key(num, 0) + b"\x01" if v else b""


def pb_bytes(num: int, v: bytes) -> bytes:
    return _key(num, 2) + _varint(len(v)) + v if v else b""


def pb_str(num: int, v: str) -> bytes:
    return pb_bytes(num, v.encode()) if v else b""


def pb_msg(num: int, payload: bytes) -> bytes:
    """Embedded message: always emitted (presence matters for oneofs)."""
    return _key(num, 2) + _varint(len(payload)) + payload


def pb_float(num: int, v: float) -> bytes:
    return _key(num, 5) + struct.pack("<f", v) if v else b""


def pb_parse(buf: bytes) -> dict[int, list]:
    """Decode a protobuf message into {field_number: [values...]}.

    Varints become ints, length-delimited fields become bytes, fixed32/64
    become raw little-endian bytes.
    """
    out: dict[int, list] = {}
    i = 0
    n = len(buf)
    while i < n:
        key = 0
        shift = 0
        while True:
            b = buf[i]
            i += 1
            key |= (b & 0x7F) << shift
            shift += 7
            if not b & 0x80:
                break
        num, wt = key >> 3, key & 7
        if wt == 0:
            v = 0
            shift = 0
            while True:
                b = buf[i]
                i += 1
                v |= (b & 0x7F) << shift
                shift += 7
                if not b & 0x80:
                    break
        elif wt == 2:
            ln = 0
            shift = 0
            while True:
                b = buf[i]
                i += 1
                ln |= (b & 0x7F) << shift
                shift += 7
                if not b & 0x80:
                    break
            v = bytes(buf[i:i + ln])
            i += ln
        elif wt == 5:
            v = bytes(buf[i:i + 4])
            i += 4
        elif wt == 1:
            v = bytes(buf[i:i + 8])
            i += 8
        else:
            raise ValueError(f"unsupported wire type {wt}")
        out.setdefault(num, []).append(v)
    return out


def pb_get(msg: dict, num: int, default=None):
    v = msg.get(num)
    return v[-1] if v else default


def pb_get_str(msg: dict, num: int) -> str:
    v = pb_get(msg, num, b"")
    return v.decode(errors="replace") if isinstance(v, bytes) else ""


# --------------------------------------------------------------------------
# Checksums (recovered from iot_driver.exe, see docs/PROTOCOL.md)
# --------------------------------------------------------------------------

CHECKSUM_BIT7, CHECKSUM_BIT8, CHECKSUM_NONE = 0, 1, 2
DANGLE_NONE, DANGLE_KEYBOARD, DANGLE_MOUSE = 0, 1, 2


def apply_checksum(payload: bytearray, kind: int) -> bytearray:
    """BIT7: payload[7] = ~sum(payload[0:7]); BIT8: payload[8] = ~sum(payload[0:8]).

    ``payload`` excludes the HID report-ID byte.
    """
    if kind == CHECKSUM_BIT7 and len(payload) >= 8:
        payload[7] = (~sum(payload[0:7])) & 0xFF
    elif kind == CHECKSUM_BIT8 and len(payload) >= 9:
        payload[8] = (~sum(payload[0:8])) & 0xFF
    return payload


# --------------------------------------------------------------------------
# HID report descriptor parsing (just enough to find top-level collections)
# --------------------------------------------------------------------------


class Collection:
    def __init__(self, usage_page: int, usage: int):
        self.usage_page = usage_page
        self.usage = usage
        self.report_ids: set[int] = set()
        self.feature_bits: dict[int, int] = {}
        self.input_bits: dict[int, int] = {}

    def __repr__(self) -> str:
        return (f"Collection(page={self.usage_page:#06x}, usage={self.usage:#x}, "
                f"ids={sorted(self.report_ids)})")


def parse_report_descriptor(rd: bytes) -> tuple[list[Collection], bool]:
    """Return (top-level application collections, uses_report_ids)."""
    cols: list[Collection] = []
    usage_page = 0
    usages: list[int] = []
    report_id = 0
    report_size = 0
    report_count = 0
    depth = 0
    cur: Collection | None = None
    uses_ids = False
    gstack: list[tuple] = []
    i = 0
    while i < len(rd):
        prefix = rd[i]
        if prefix == 0xFE:  # long item
            size = rd[i + 1] if i + 1 < len(rd) else 0
            i += 3 + size
            continue
        size = (0, 1, 2, 4)[prefix & 3]
        typ = (prefix >> 2) & 3
        tag = prefix >> 4
        data = rd[i + 1:i + 1 + size]
        val = int.from_bytes(data, "little") if data else 0
        i += 1 + size
        if typ == 1:  # global
            if tag == 0:
                usage_page = val
            elif tag == 7:
                report_size = val
            elif tag == 8:
                report_id = val
                uses_ids = True
            elif tag == 9:
                report_count = val
            elif tag == 10:
                gstack.append((usage_page, report_size, report_id, report_count))
            elif tag == 11 and gstack:
                usage_page, report_size, report_id, report_count = gstack.pop()
        elif typ == 2:  # local
            if tag == 0:
                usages.append(val if size < 4 else val & 0xFFFF)
        elif typ == 0:  # main
            if tag == 10:  # collection
                if depth == 0:
                    cur = Collection(usage_page, usages[0] if usages else 0)
                    cols.append(cur)
                depth += 1
            elif tag == 12:  # end collection
                depth = max(0, depth - 1)
                if depth == 0:
                    cur = None
            elif tag in (8, 9, 11) and cur is not None:  # input / output / feature
                cur.report_ids.add(report_id)
                if tag != 9:
                    bits = report_size * report_count
                    tgt = cur.input_bits if tag == 8 else cur.feature_bits
                    tgt[report_id] = tgt.get(report_id, 0) + bits
            usages = []
    return cols, uses_ids


# --------------------------------------------------------------------------
# Supported device table (extracted from the vendor binary at install time)
# --------------------------------------------------------------------------


class DevSpec:
    __slots__ = ("vid", "pid", "usage", "usage_page", "interface_number",
                 "dongle_common", "ble", "kind")

    def __init__(self, **kw):
        self.vid = kw.get("vid")
        self.pid = kw.get("pid")
        self.usage = kw.get("usage")
        self.usage_page = kw.get("usage_page")
        self.interface_number = kw.get("interface_number", -1)
        self.dongle_common = kw.get("dongle_common", False)
        self.ble = kw.get("ble", False)
        self.kind = kw.get("kind", "support")


_ENTRY_RE = re.compile(r"\{([^}]*)\}")
_KV_RE = re.compile(r"(\w+)\s*=\s*(-?0x[0-9a-fA-F]+|-?\d+|true|false)")


def load_device_table(path: str | None) -> list[DevSpec]:
    specs: list[DevSpec] = []
    text = ""
    if path and os.path.exists(path):
        with open(path, encoding="utf-8", errors="replace") as f:
            text = f.read()
    if not text:
        LOG.warning("device table %s not found; using generic VID 0x3151 rules", path)
        return [
            DevSpec(vid=0x3151, pid=None, usage=0x2, usage_page=0xFFFF, interface_number=2),
            DevSpec(vid=0x3151, pid=None, usage=0x1, usage_page=0xFFFF, interface_number=1,
                    kind="vender"),
        ]
    section = "support"
    for line in text.splitlines():
        m = re.match(r"\s*(\w+)\s*=\s*\[", line)
        if m:
            section = m.group(1)
            continue
        em = _ENTRY_RE.search(line)
        if not em:
            continue
        kv = {}
        for k, v in _KV_RE.findall(em.group(1)):
            if v in ("true", "false"):
                kv[k] = v == "true"
            else:
                kv[k] = int(v, 0)
        kv["kind"] = section
        specs.append(DevSpec(**kv))
    return specs


# --------------------------------------------------------------------------
# hidraw backend
# --------------------------------------------------------------------------


def _ioc(direction: int, typ: str, nr: int, size: int) -> int:
    return (direction << 30) | (size << 16) | (ord(typ) << 8) | nr


def HIDIOCSFEATURE(n: int) -> int:
    return _ioc(3, "H", 0x06, n)


def HIDIOCGFEATURE(n: int) -> int:
    return _ioc(3, "H", 0x07, n)


class HidNode:
    """One /dev/hidrawN interface."""

    def __init__(self, devnode: str, bus: int, vid: int, pid: int, interface: int,
                 collections: list[Collection], uses_ids: bool, name: str):
        self.devnode = devnode
        self.bus = bus
        self.vid = vid
        self.pid = pid
        self.interface = interface
        self.collections = collections
        self.uses_ids = uses_ids
        self.name = name

    def has_collection(self, page: int, usage: int) -> Collection | None:
        for c in self.collections:
            if c.usage_page == page and c.usage == usage:
                return c
        return None


def enumerate_hidraw() -> list[HidNode]:
    nodes: list[HidNode] = []
    for sysnode in sorted(glob.glob("/sys/class/hidraw/hidraw*")):
        try:
            hiddev = os.path.realpath(os.path.join(sysnode, "device"))
            with open(os.path.join(hiddev, "uevent")) as f:
                ue = dict(l.strip().split("=", 1) for l in f if "=" in l)
            bus_s, vid_s, pid_s = ue["HID_ID"].split(":")
            with open(os.path.join(hiddev, "report_descriptor"), "rb") as f:
                rd = f.read()
            cols, uses_ids = parse_report_descriptor(rd)
            interface = -1
            ifn = os.path.join(os.path.dirname(hiddev), "bInterfaceNumber")
            if os.path.exists(ifn):
                with open(ifn) as f:
                    interface = int(f.read().strip(), 16)
            nodes.append(HidNode("/dev/" + os.path.basename(sysnode), int(bus_s, 16),
                                 int(vid_s, 16), int(pid_s, 16), interface, cols, uses_ids,
                                 ue.get("HID_NAME", "")))
        except (OSError, KeyError, ValueError) as e:
            LOG.debug("skip %s: %s", sysnode, e)
    return nodes


class HidHandle:
    """An open hidraw file descriptor with serialized access."""

    def __init__(self, devnode: str):
        self.devnode = devnode
        self.fd = os.open(devnode, os.O_RDWR | os.O_NONBLOCK | os.O_CLOEXEC)
        self.lock = threading.RLock()

    def close(self) -> None:
        try:
            os.close(self.fd)
        except OSError:
            pass

    def set_feature(self, data: bytes) -> None:
        buf = bytearray(data)
        fcntl.ioctl(self.fd, HIDIOCSFEATURE(len(buf)), buf)

    def get_feature(self, report_id: int, length: int) -> bytes:
        buf = bytearray(length)
        buf[0] = report_id
        n = fcntl.ioctl(self.fd, HIDIOCGFEATURE(length), buf, True)
        return bytes(buf[:n]) if isinstance(n, int) and 0 < n <= length else bytes(buf)

    def write(self, data: bytes) -> int:
        return os.write(self.fd, data)

    def read(self, size: int = 256, timeout: float = 0.0) -> bytes | None:
        r, _, _ = select.select([self.fd], [], [], timeout)
        if not r:
            return None
        try:
            return os.read(self.fd, size)
        except BlockingIOError:
            return None


# --------------------------------------------------------------------------
# Device manager
# --------------------------------------------------------------------------

REPORT_LEN = 64            # payload bytes of the vendor feature report
FEATURE_LEN = REPORT_LEN + 1  # + report ID byte
DEVTYPE_KEYBOARD, DEVTYPE_BOOT, DEVTYPE_VENDER = 0, 1, 2

# Commands (see docs/PROTOCOL.md for where each was found in iot_driver.exe).
CMD_GET_INFOR = 0x8F       # FEA_CMD_GET_INFOR: reply[1..5] = firmware device id (u32 LE)
CMD_PREPARE = 0xFE         # [0xFE, 0x40] sent before the id query
CMD_DONGLE_SELECT = 0xF6   # [0xF6, code] route following traffic to a dongle slot
CMD_DONGLE_STATUS = 0xF7   # dongle-local status (slot online/battery, reply-ready flag)
CMD_DONGLE_FETCH = 0xFC    # copy the paired device's last reply into the feature buffer
DONGLE_ID_FLAG = 0x80000000

# Rust code: code = 0x0D050A >> (8 * slot); slot 0 = keyboard, 1 = mouse, 2 = dongle.
DONGLE_SELECT_CODE = {DANGLE_KEYBOARD: 0x0A, DANGLE_MOUSE: 0x05, DANGLE_NONE: 0x0D}

DONGLE_ONLINE_TRIES = 15     # vendor: 15 status polls, 100 ms apart
DONGLE_ONLINE_INTERVAL = 0.1
DONGLE_REPLY_TIMEOUT = 1.5   # vendor gives up after 15 x 100 ms ("f7 wait read timeout")
DONGLE_REPLY_POLL = 0.004
DONGLE_STATUS_FRESH = 1.0    # skip the online check if confirmed this recently (s)


class DeviceNotOnline(OSError):
    pass


class Device:
    """A matched vendor interface (direct USB device, boot loader or dongle)."""

    def __init__(self, node: HidNode, spec: DevSpec):
        self.node = node
        self.spec = spec
        self.path = node.devnode
        self.id = 0
        self.battery = 0
        self.online = True
        self.dongle: DongleState | None = None
        self.selected: int | None = None   # dongle slot currently routed to
        self.awaiting_reply = False        # a command was sent through the dongle

    @property
    def devtype(self) -> int:
        return DEVTYPE_BOOT if self.spec.kind == "boot" else DEVTYPE_KEYBOARD


class DongleSlot:
    def __init__(self):
        self.present = False  # the dongle currently reports this slot
        self.id = 0           # firmware device id of the paired device (0 = unknown)
        self.battery = 0
        self.online = False

    def key(self) -> tuple:
        return (self.present, self.id, self.battery, self.online)


class DongleState:
    def __init__(self):
        self.keyboard = DongleSlot()
        self.mouse = DongleSlot()
        self.reply_ready = False
        self.updated_at = 0.0  # time.monotonic() of the last 0xF7 reply

    def slot(self, dangle: int) -> DongleSlot | None:
        return {DANGLE_KEYBOARD: self.keyboard, DANGLE_MOUSE: self.mouse}.get(dangle)

    def update(self, r: bytes) -> None:
        """Decode a 0xF7 reply (decoder at 0x576961 in iot_driver.exe).

        r[1]/r[2]: battery % of keyboard/mouse slot; r[3]/r[4] == 0: slot online;
        r[5] == 1: reply ready; r[6]: 1 or 3 -> keyboard slot reported, 2 -> mouse slot.
        """
        kind = r[6]
        self.reply_ready = r[5] == 1
        self.updated_at = time.monotonic()
        kb, ms = self.keyboard, self.mouse
        kb.present = kind in (1, 3)
        ms.present = kind == 2
        if kb.present:
            kb.battery, kb.online = r[1], r[3] == 0
        else:
            kb.online = False
        if ms.present:
            ms.battery, ms.online = r[2], r[4] == 0
        else:
            ms.online = False

    def key(self) -> tuple:
        return self.keyboard.key() + self.mouse.key()


class DeviceManager:
    def __init__(self, table: list[DevSpec]):
        self.table = table
        self.devices: dict[str, Device] = {}
        self.handles: dict[str, HidHandle] = {}
        self.lock = threading.RLock()
        self.version = 0
        self.cond = threading.Condition(self.lock)
        self.wireless_poll_paused = False
        # Number of open watchDevList streams (the official UI).  With none, the
        # driver leaves the keyboard alone so a WebHID app can use it.
        self.clients = 0

    def release_all(self) -> None:
        """Forget every device and close every hidraw handle."""
        with self.lock:
            paths = list(self.handles)
            self.devices.clear()
            self.version += 1
        for path in paths:
            self.drop_handle(path)

    # ---- handles -------------------------------------------------------
    def handle(self, path: str) -> HidHandle:
        with self.lock:
            h = self.handles.get(path)
            if h is None:
                h = HidHandle(path)
                self.handles[path] = h
            return h

    def drop_handle(self, path: str) -> None:
        with self.lock:
            h = self.handles.pop(path, None)
        if h:
            h.close()

    # ---- raw transfers -------------------------------------------------
    def send_feature(self, path: str, msg: bytes, checksum: int) -> None:
        payload = bytearray(msg[:REPORT_LEN])
        payload += bytes(REPORT_LEN - len(payload))
        apply_checksum(payload, checksum)
        h = self.handle(path)
        with h.lock:
            try:
                h.set_feature(bytes([0]) + bytes(payload))
            except OSError:
                self.drop_handle(path)
                raise

    def read_feature(self, path: str) -> bytes:
        h = self.handle(path)
        with h.lock:
            try:
                data = h.get_feature(0, FEATURE_LEN)
            except OSError:
                self.drop_handle(path)
                raise
        return data[1:FEATURE_LEN]

    def query(self, path: str, msg: bytes, checksum: int = CHECKSUM_BIT7,
              wait: float = 0.02) -> bytes:
        self.send_feature(path, msg, checksum)
        time.sleep(wait)
        return self.read_feature(path)

    # ---- RPC-level send / read -------------------------------------------
    def send(self, path: str, msg: bytes, checksum: int, dangle: int) -> None:
        dev = self.devices.get(path)
        if dev is None or dev.dongle is None:
            self.send_feature(path, msg, checksum)
            return
        h = self.handle(path)
        with h.lock:
            self._dongle_route(dev, dangle)
            self.send_feature(path, msg, checksum)
            dev.awaiting_reply = True

    def read(self, path: str) -> bytes:
        dev = self.devices.get(path)
        if dev is None or dev.dongle is None:
            return self.read_feature(path)
        h = self.handle(path)
        with h.lock:
            return self._dongle_fetch(dev)

    # ---- 2.4 GHz shared dongle ("dongle_common") ---------------------------
    def dongle_status(self, dev: Device) -> bytes:
        """Send [0xF7] and return the dongle's 7+ byte status (retries on all-zero)."""
        r = b""
        for _ in range(10):
            r = self.query(dev.path, bytes([CMD_DONGLE_STATUS]), CHECKSUM_NONE, wait=0.002)
            if any(r):
                dev.dongle.update(r)
                return r
            time.sleep(0.01)
        raise OSError(errno.EIO, "dongle status unavailable")

    def _dongle_route(self, dev: Device, dangle: int) -> None:
        """Wait until the target slot is online, then select it (FUN_0056bb30)."""
        slot = dev.dongle.slot(dangle)
        fresh = time.monotonic() - dev.dongle.updated_at < DONGLE_STATUS_FRESH
        if slot is not None and not (fresh and slot.present and slot.online):
            for i in range(DONGLE_ONLINE_TRIES):
                self.dongle_status(dev)
                if slot.present and slot.online:
                    break
                time.sleep(DONGLE_ONLINE_INTERVAL)
            else:
                raise DeviceNotOnline(errno.ENODEV, "dev is not online")
        code = DONGLE_SELECT_CODE.get(dangle, DONGLE_SELECT_CODE[DANGLE_NONE])
        if dev.selected != code:
            self.send_feature(dev.path, bytes([CMD_DONGLE_SELECT, code]), CHECKSUM_NONE)
            time.sleep(0.01)
            dev.selected = code

    def _dongle_fetch(self, dev: Device) -> bytes:
        """Wait for the paired device's reply, then pull it with [0xFC] (FUN_0056c520)."""
        if dev.awaiting_reply:
            deadline = time.monotonic() + DONGLE_REPLY_TIMEOUT
            time.sleep(0.003)
            while True:
                self.dongle_status(dev)
                if dev.dongle.reply_ready:
                    break
                if time.monotonic() > deadline:
                    dev.awaiting_reply = False
                    raise OSError(errno.ETIMEDOUT, "f7 wait read timeout")
                time.sleep(DONGLE_REPLY_POLL)
            dev.awaiting_reply = False
        self.send_feature(dev.path, bytes([CMD_DONGLE_FETCH]), CHECKSUM_NONE)
        time.sleep(0.005)
        return self.read_feature(dev.path)

    # ---- enumeration ---------------------------------------------------
    def match(self, node: HidNode) -> DevSpec | None:
        for spec in self.table:
            if spec.kind not in ("support", "boot"):
                continue
            if spec.vid != node.vid or (spec.pid is not None and spec.pid != node.pid):
                continue
            if not node.has_collection(spec.usage_page, spec.usage):
                continue
            if spec.interface_number not in (-1, None) and node.interface != -1 \
                    and spec.interface_number != node.interface:
                continue
            return spec
        return None

    def vender_nodes(self) -> list[HidNode]:
        out = []
        for node in enumerate_hidraw():
            for spec in self.table:
                if spec.kind != "vender":
                    continue
                if spec.vid is not None and (spec.vid != node.vid or spec.pid != node.pid):
                    continue
                if not node.has_collection(spec.usage_page, spec.usage):
                    continue
                if spec.interface_number not in (-1, None) and node.interface != -1 \
                        and spec.interface_number != node.interface:
                    continue
                # only forward vendor interfaces of devices we manage
                if any(d.node.vid == node.vid and d.node.pid == node.pid
                       for d in self.devices.values()):
                    out.append(node)
                break
        return out

    def rescan(self) -> bool:
        """Re-enumerate; returns True if the visible device list changed."""
        found: dict[str, tuple[HidNode, DevSpec]] = {}
        for node in enumerate_hidraw():
            spec = self.match(node)
            if spec:
                found[node.devnode] = (node, spec)
        changed = False
        with self.lock:
            for path in list(self.devices):
                if path not in found or self.devices[path].node.pid != found[path][0].pid:
                    LOG.info("device removed: %s", path)
                    del self.devices[path]
                    self.drop_handle(path)
                    changed = True
            new = [(p, n, s) for p, (n, s) in found.items() if p not in self.devices]
        for path, node, spec in new:  # identify outside the global lock (slow on 2.4 GHz)
            dev = Device(node, spec)
            try:
                self.identify(dev)
            except OSError as e:
                LOG.warning("cannot use %s (%s); check udev permissions", path, e)
                self.drop_handle(path)
                continue
            LOG.info("device added: %s %04x:%04x id=%d dongle=%s", path, node.vid,
                     node.pid, dev.id, spec.dongle_common)
            with self.lock:
                self.devices[path] = dev
            changed = True
        return changed

    # ---- device identity ----------------------------------------------
    def identify(self, dev: Device) -> None:
        if dev.spec.dongle_common:
            dev.dongle = DongleState()
            self.poll_dongle(dev)
            return
        if dev.spec.kind == "boot":
            dev.id = -1
            return
        h = self.handle(dev.path)
        with h.lock:
            dev.id = self.read_device_id(dev.path)

    def read_device_id(self, path: str) -> int:
        """Wired device id: [0x8F] (BIT7) -> reply[1..5] little-endian (device manager 0x44855c)."""
        for attempt in range(4):
            if attempt == 2:  # vendor sends [0xFE, 0x40] before the query on some paths
                self.send_feature(path, bytes([CMD_PREPARE, 0x40]), CHECKSUM_NONE)
                time.sleep(0.01)
            r = self.query(path, bytes([CMD_GET_INFOR]), CHECKSUM_BIT7)
            if r and r[0] == CMD_GET_INFOR:
                return int.from_bytes(r[1:5], "little") & 0x7FFFFFFF
            time.sleep(0.03)
        return -1

    def read_dongle_id(self, dev: Device, dangle: int) -> int:
        """Paired device id through the dongle (0x56d900): [0xFE,0x40], route, [0x8F]."""
        self.send_feature(dev.path, bytes([CMD_PREPARE, 0x40]), CHECKSUM_NONE)
        time.sleep(0.01)
        for _ in range(3):
            self._dongle_route(dev, dangle)
            self.send_feature(dev.path, bytes([CMD_GET_INFOR]), CHECKSUM_BIT7)
            dev.awaiting_reply = True
            r = self._dongle_fetch(dev)
            if r and r[0] == CMD_GET_INFOR and any(r[1:5]):
                return int.from_bytes(r[1:5], "little") & 0x7FFFFFFF
            time.sleep(0.05)
        return 0

    def poll_dongle(self, dev: Device) -> bool:
        """Refresh paired-device ids/status behind a shared 2.4 GHz dongle.

        Mirrors the vendor's wireless loop (FUN_005732c0): poll [0xF7]; when a slot is
        present but its id is unknown, fetch the id. Returns True if anything changed.
        """
        h = self.handle(dev.path)
        with h.lock:
            before = dev.dongle.key()
            self.dongle_status(dev)
            for dangle in (DANGLE_KEYBOARD, DANGLE_MOUSE):
                slot = dev.dongle.slot(dangle)
                if slot.present and slot.online and not slot.id:
                    try:
                        slot.id = self.read_dongle_id(dev, dangle)
                    except OSError as e:
                        LOG.debug("id query via dongle %s failed: %s", dev.path, e)
            return dev.dongle.key() != before

    # ---- device list message -----------------------------------------
    def device_list_pb(self, change_type: int) -> bytes:
        out = b""
        with self.lock:
            devs = list(self.devices.values())
        for d in devs:
            if d.dongle is None:
                dev = (pb_uint(1, d.devtype) + pb_bool(2, False) + pb_str(3, d.path)
                       + pb_uint(4, d.id) + pb_uint(5, d.battery) + pb_bool(6, d.online)
                       + pb_uint(7, d.node.vid) + pb_uint(8, d.node.pid))
                out += pb_msg(1, pb_msg(1, dev))
            else:
                kb, ms = d.dongle.keyboard, d.dongle.mouse

                def status(slot: DongleSlot) -> bytes:
                    if not slot.id:
                        return pb_msg(1, b"")  # oneof: empty
                    return pb_msg(2, pb_uint(1, slot.battery) + pb_bool(2, slot.online))

                dc = (pb_msg(1, status(kb)) + pb_msg(2, status(ms)) + pb_str(3, d.path)
                      + pb_uint(5, (DONGLE_ID_FLAG | kb.id) if kb.id else 0)
                      + pb_uint(6, (DONGLE_ID_FLAG | ms.id) if ms.id else 0)
                      + pb_uint(7, d.node.vid) + pb_uint(8, d.node.pid))
                out += pb_msg(1, pb_msg(2, dc))
        return out + pb_uint(2, change_type)


# --------------------------------------------------------------------------
# Key/value store (the vendor driver uses an embedded sled database)
# --------------------------------------------------------------------------


class KvStore:
    def __init__(self, root: str):
        self.root = root
        self.lock = threading.Lock()
        os.makedirs(root, exist_ok=True)

    def _file(self, dbpath: str) -> str:
        safe = re.sub(r"[^A-Za-z0-9._-]", "_", dbpath or "default")
        return os.path.join(self.root, safe + ".json")

    def _load(self, dbpath: str) -> dict[bytes, bytes]:
        try:
            with open(self._file(dbpath)) as f:
                raw = json.load(f)
            return {base64.b64decode(k): base64.b64decode(v) for k, v in raw.items()}
        except (OSError, ValueError):
            return {}

    def _save(self, dbpath: str, data: dict[bytes, bytes]) -> None:
        tmp = self._file(dbpath) + ".tmp"
        with open(tmp, "w") as f:
            json.dump({base64.b64encode(k).decode(): base64.b64encode(v).decode()
                       for k, v in data.items()}, f)
        os.replace(tmp, self._file(dbpath))

    def insert(self, dbpath: str, key: bytes, value: bytes) -> None:
        with self.lock:
            d = self._load(dbpath)
            d[key] = value
            self._save(dbpath, d)

    def get(self, dbpath: str, key: bytes) -> bytes | None:
        with self.lock:
            return self._load(dbpath).get(key)

    def delete(self, dbpath: str, key: bytes) -> None:
        with self.lock:
            d = self._load(dbpath)
            if d.pop(key, None) is not None:
                self._save(dbpath, d)

    def items(self, dbpath: str) -> list[tuple[bytes, bytes]]:
        with self.lock:
            return sorted(self._load(dbpath).items())


# --------------------------------------------------------------------------
# System info / microphone helpers
# --------------------------------------------------------------------------


class SysInfo:
    def __init__(self):
        self._cpu_prev = self._cpu_times()

    @staticmethod
    def _cpu_times() -> tuple[int, int]:
        with open("/proc/stat") as f:
            vals = [int(x) for x in f.readline().split()[1:]]
        idle = vals[3] + (vals[4] if len(vals) > 4 else 0)
        return sum(vals), idle

    def snapshot(self) -> bytes:
        st = os.statvfs("/")
        total, avail = st.f_blocks * st.f_frsize, st.f_bavail * st.f_frsize
        up = down = 0
        with open("/proc/net/dev") as f:
            for line in f.readlines()[2:]:
                name, rest = line.split(":", 1)
                if name.strip() == "lo":
                    continue
                cols = rest.split()
                down += int(cols[0])
                up += int(cols[8])
        mem = {}
        with open("/proc/meminfo") as f:
            for line in f:
                k, v = line.split(":", 1)
                mem[k] = int(v.split()[0]) * 1024
        mem_total = mem.get("MemTotal", 0)
        mem_used = mem_total - mem.get("MemAvailable", 0)
        temp = 0.0
        for z in glob.glob("/sys/class/thermal/thermal_zone*/temp"):
            try:
                with open(z) as f:
                    temp = max(temp, int(f.read()) / 1000.0)
            except (OSError, ValueError):
                pass
        cur = self._cpu_times()
        dt, di = cur[0] - self._cpu_prev[0], cur[1] - self._cpu_prev[1]
        self._cpu_prev = cur
        usage = 100.0 * (1 - di / dt) if dt else 0.0
        return (pb_uint(1, total) + pb_uint(2, avail) + pb_uint(3, up) + pb_uint(4, down)
                + pb_float(5, temp) + pb_uint(6, mem_total) + pb_uint(7, mem_used)
                + pb_float(8, usage))


def _pactl(*args: str) -> str | None:
    if not shutil.which("pactl"):
        return None
    try:
        return subprocess.run(["pactl", *args], capture_output=True, text=True,
                              timeout=3).stdout
    except (OSError, subprocess.SubprocessError):
        return None


def mic_is_muted() -> bool:
    out = _pactl("get-source-mute", "@DEFAULT_SOURCE@") or ""
    return "yes" in out.lower()


def mic_set_mute(mute: bool | None) -> str:
    arg = "toggle" if mute is None else ("1" if mute else "0")
    return "" if _pactl("set-source-mute", "@DEFAULT_SOURCE@", arg) is not None \
        else "pactl not available"


# --------------------------------------------------------------------------
# gRPC-web server
# --------------------------------------------------------------------------


def grpc_frame(payload: bytes, trailer: bool = False) -> bytes:
    return bytes([0x80 if trailer else 0x00]) + struct.pack(">I", len(payload)) + payload


def grpc_trailer(status: int = 0, message: str = "") -> bytes:
    return grpc_frame(f"grpc-status:{status}\r\ngrpc-message:{message}\r\n".encode(), True)


class Driver:
    """RPC implementations."""

    STREAMING = {"watchDevList", "watchVender", "watchSystemInfo", "upgradeOTAGATT"}

    def __init__(self, mgr: DeviceManager, kv: KvStore):
        self.mgr = mgr
        self.kv = kv
        self.stop = threading.Event()

    # -- unary --------------------------------------------------------------
    def sendMsg(self, req: dict) -> bytes:
        return self._send(req)

    def sendRawFeature(self, req: dict) -> bytes:
        return self._send(req)

    def _send(self, req: dict) -> bytes:
        path = pb_get_str(req, 1)
        msg = pb_get(req, 2, b"")
        ck = pb_get(req, 3, CHECKSUM_BIT7)
        dangle = pb_get(req, 4, DANGLE_NONE)
        LOG.debug("sendMsg %s ck=%d dangle=%d %s", path, ck, dangle, msg.hex())
        try:
            self.mgr.send(path, msg, ck, dangle)
            return b""
        except Exception as e:  # noqa: BLE001 - report to UI as err string
            LOG.debug("send %s failed: %s", path, e)
            return pb_str(1, str(e) or "send failed")

    def readMsg(self, req: dict) -> bytes:
        return self._read(req)

    def readRawFeature(self, req: dict) -> bytes:
        return self._read(req)

    def _read(self, req: dict) -> bytes:
        path = pb_get_str(req, 1)
        try:
            data = self.mgr.read(path)
            LOG.debug("readMsg %s -> %s", path, data.hex())
            return pb_bytes(2, data)
        except Exception as e:  # noqa: BLE001
            LOG.debug("read %s failed: %s", path, e)
            return pb_str(1, str(e) or "read failed")

    def cleanDev(self, req: dict) -> bytes:
        self.mgr.drop_handle(pb_get_str(req, 1))
        return b""

    def setLightType(self, req: dict) -> bytes:
        LOG.info("setLightType(%s) ignored: music/screen sync lighting is not implemented",
                 pb_get(req, 2, 0))
        return b""

    def changeWirelessLoopStatus(self, req: dict) -> bytes:
        self.mgr.wireless_poll_paused = bool(pb_get(req, 1, 0))
        return b""

    def muteMicrophone(self, req: dict) -> bytes:
        return pb_str(1, mic_set_mute(bool(pb_get(req, 1, 0))))

    def toggleMicrophoneMute(self, req: dict) -> bytes:
        return pb_str(1, mic_set_mute(None))

    def getMicrophoneMute(self, req: dict) -> bytes:
        return pb_bool(1, mic_is_muted())

    def insertDb(self, req: dict) -> bytes:
        self.kv.insert(pb_get_str(req, 1), pb_get(req, 2, b""), pb_get(req, 3, b""))
        return b""

    def deleteItemFromDb(self, req: dict) -> bytes:
        self.kv.delete(pb_get_str(req, 1), pb_get(req, 2, b""))
        return b""

    def getItemFromDb(self, req: dict) -> bytes:
        v = self.kv.get(pb_get_str(req, 1), pb_get(req, 2, b""))
        return pb_bytes(1, v) if v is not None else pb_str(2, "not found")

    def getAllKeysFromDb(self, req: dict) -> bytes:
        return b"".join(pb_msg(1, k) for k, _ in self.kv.items(pb_get_str(req, 1)))

    def getAllValuesFromDb(self, req: dict) -> bytes:
        return b"".join(pb_msg(1, v) for _, v in self.kv.items(pb_get_str(req, 1)))

    def getVersion(self, req: dict) -> bytes:
        return pb_str(1, DRIVER_VERSION) + pb_str(2, time.strftime("%Y-%m-%d %H:%M:%S"))

    def getWeather(self, req: dict) -> bytes:
        return pb_str(1, json.dumps({"errcode": "-1", "errmsg": "weather not supported"}))

    # -- streaming ----------------------------------------------------------
    def watchDevList(self, req: dict, emit) -> None:
        with self.mgr.lock:
            self.mgr.clients += 1
        try:
            self.mgr.rescan()
            emit(self.mgr.device_list_pb(0))
            last = self.mgr.version
            while not self.stop.is_set() and emit.alive():
                with self.mgr.cond:
                    self.mgr.cond.wait_for(
                        lambda: self.mgr.version != last or self.stop.is_set(), timeout=2)
                if self.mgr.version != last:
                    last = self.mgr.version
                    emit(self.mgr.device_list_pb(3))
        finally:
            with self.mgr.lock:
                self.mgr.clients -= 1
                idle = self.mgr.clients == 0
            if idle:
                LOG.info("no UI connected; releasing devices")
                self.mgr.release_all()

    def watchSystemInfo(self, req: dict, emit) -> None:
        si = SysInfo()
        while not self.stop.is_set() and emit.alive():
            time.sleep(1)
            emit(si.snapshot())

    def watchVender(self, req: dict, emit) -> None:
        """Forward vendor-collection input reports (on-keyboard events)."""
        handles: dict[str, tuple[HidHandle, set[int]]] = {}
        try:
            while not self.stop.is_set() and emit.alive():
                for node in self.mgr.vender_nodes():
                    if node.devnode in handles:
                        continue
                    ids: set[int] = set()
                    for c in node.collections:
                        if c.usage_page >= 0xFF00:
                            ids |= c.report_ids
                    try:
                        handles[node.devnode] = (HidHandle(node.devnode), ids)
                    except OSError as e:
                        LOG.debug("vender open %s: %s", node.devnode, e)
                if not handles:
                    time.sleep(1)
                    continue
                fds = {h.fd: (p, h, ids) for p, (h, ids) in handles.items()}
                r, _, _ = select.select(list(fds), [], [], 1.0)
                for fd in r:
                    p, h, ids = fds[fd]
                    try:
                        data = os.read(fd, 256)
                    except OSError:
                        h.close()
                        handles.pop(p, None)
                        continue
                    # Only vendor reports; never forward keystroke/mouse reports.
                    if data and data[0] in ids:
                        emit(pb_bytes(1, data))
        finally:
            for h, _ in handles.values():
                h.close()

    def upgradeOTAGATT(self, req: dict, emit) -> None:
        emit(pb_str(2, "OTA firmware upgrade is not supported by the Linux driver"))


# Only the Electron UI (a file:// page) and non-browser clients may talk to the driver.
# Without this, any website open in a browser could reprogram the keyboard via
# http://127.0.0.1:3814 (e.g. install macros that type arbitrary text).
ALLOWED_ORIGINS = {"file://", "null"}


class Emitter:
    """Callable that writes one stream message; ``alive()`` detects a closed client."""

    def __init__(self, write, conn):
        self._write = write
        self._conn = conn

    def __call__(self, payload: bytes) -> None:
        self._write(payload)

    def alive(self) -> bool:
        try:
            r, _, _ = select.select([self._conn], [], [], 0)
            return not r or bool(self._conn.recv(1, socket.MSG_PEEK))
        except OSError:
            return False


class GrpcWebHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    driver: Driver = None  # set at startup

    def log_message(self, fmt, *args):  # route to logging
        LOG.debug("http: " + fmt, *args)

    def _origin_ok(self) -> bool:
        origin = self.headers.get("Origin")
        if origin is None or origin in ALLOWED_ORIGINS:
            return True
        LOG.warning("rejected request from origin %r", origin)
        self.send_response(403)
        self.send_header("Content-Length", "0")
        self.end_headers()
        return False

    def _cors(self) -> None:
        self.send_header("Access-Control-Allow-Origin", self.headers.get("Origin") or "*")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers",
                         self.headers.get("Access-Control-Request-Headers") or "*")
        self.send_header("Access-Control-Expose-Headers",
                         "grpc-status, grpc-message, grpc-encoding, grpc-accept-encoding")
        self.send_header("Access-Control-Max-Age", "86400")

    def do_OPTIONS(self):  # noqa: N802
        if not self._origin_ok():
            return
        self.send_response(204)
        self._cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_POST(self):  # noqa: N802
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length else b""
        if not self._origin_ok():
            return
        method = self.path.rstrip("/").rsplit("/", 1)[-1]
        ctype = (self.headers.get("Content-Type") or "").lower()
        text = "grpc-web-text" in ctype
        if text:
            body = base64.b64decode(body + b"=" * (-len(body) % 4))
        req = {}
        if len(body) >= 5 and body[0] == 0:
            (ln,) = struct.unpack(">I", body[1:5])
            req = pb_parse(body[5:5 + ln])
        fn = getattr(self.driver, method, None)
        if fn is None or method.startswith("_") or not self.path.startswith("/driver.DriverGrpc/"):
            self._unary_reply(text, None, 12, f"unimplemented: {self.path}")
            return
        if method in Driver.STREAMING:
            self._stream(fn, req, text)
            return
        try:
            payload = fn(req)
            self._unary_reply(text, payload)
        except Exception as e:  # noqa: BLE001
            LOG.exception("rpc %s failed", method)
            self._unary_reply(text, None, 13, str(e))

    def _encode(self, data: bytes, text: bool) -> bytes:
        return base64.b64encode(data) if text else data

    def _unary_reply(self, text: bool, payload: bytes | None, status: int = 0,
                     message: str = "") -> None:
        body = (grpc_frame(payload) if payload is not None else b"") + \
            grpc_trailer(status, message)
        body = self._encode(body, text)
        self.send_response(200)
        self._cors()
        self.send_header("Content-Type",
                         "application/grpc-web-text" if text else "application/grpc-web+proto")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _stream(self, fn, req: dict, text: bool) -> None:
        self.send_response(200)
        self._cors()
        self.send_header("Content-Type",
                         "application/grpc-web-text" if text else "application/grpc-web+proto")
        self.send_header("Transfer-Encoding", "chunked")
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.flush()

        def chunk(data: bytes) -> None:
            data = self._encode(data, text)
            self.wfile.write(b"%x\r\n%s\r\n" % (len(data), data))
            self.wfile.flush()

        try:
            fn(req, Emitter(lambda payload: chunk(grpc_frame(payload)), self.connection))
            chunk(grpc_trailer())
            self.wfile.write(b"0\r\n\r\n")
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass  # client went away
        self.close_connection = True


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def hotplug_loop(mgr: DeviceManager, stop: threading.Event, interval: float) -> None:
    """Poll for USB hot-plug and dongle status changes while a UI is connected."""
    while not stop.is_set():
        if mgr.clients == 0:  # idle: don't touch the keyboard (a WebHID app may own it)
            stop.wait(interval)
            continue
        try:
            changed = mgr.rescan()
            if not mgr.wireless_poll_paused:
                for d in list(mgr.devices.values()):
                    if d.dongle is not None:
                        try:
                            changed |= mgr.poll_dongle(d)
                        except OSError as e:
                            LOG.debug("dongle poll %s: %s", d.path, e)
            if changed:
                with mgr.cond:
                    mgr.version += 1
                    mgr.cond.notify_all()
        except Exception:  # noqa: BLE001
            LOG.exception("hotplug loop error")
        stop.wait(interval)


def main(argv=None) -> int:
    here = os.path.dirname(os.path.abspath(__file__))
    state_home = os.environ.get("XDG_STATE_HOME", os.path.expanduser("~/.local/state"))
    ap = argparse.ArgumentParser(description=__doc__.strip().splitlines()[0])
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=3814)
    ap.add_argument("--devices", default=os.path.join(here, "devices.toml"),
                    help="device table extracted from the vendor iot_driver.exe")
    ap.add_argument("--db", default=os.path.join(state_home, "ajazz-driver", "db"),
                    help="UI key/value store (kept across reinstalls)")
    ap.add_argument("--poll", type=float, default=2.0, help="hot-plug poll interval (s)")
    ap.add_argument("--list", action="store_true", help="list matched devices and exit")
    ap.add_argument("-v", "--verbose", action="count", default=0)
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.DEBUG if args.verbose > 1 else
                        logging.INFO if args.verbose else logging.WARNING,
                        format="%(asctime)s %(levelname)s %(message)s")

    mgr = DeviceManager(load_device_table(args.devices))
    if args.list:
        mgr.rescan()
        for d in mgr.devices.values():
            print(f"{d.path}  {d.node.vid:04x}:{d.node.pid:04x}  if={d.node.interface}  "
                  f"id={d.id}  dongle={bool(d.dongle)}  {d.node.name}")
            if d.dongle:
                for nm, s in (("keyboard", d.dongle.keyboard), ("mouse", d.dongle.mouse)):
                    print(f"    {nm}: id={s.id} online={s.online} battery={s.battery}")
        return 0

    driver = Driver(mgr, KvStore(args.db))
    GrpcWebHandler.driver = driver
    try:
        srv = Server((args.host, args.port), GrpcWebHandler)
    except OSError as e:
        if e.errno == errno.EADDRINUSE:
            LOG.error("port %d already in use (driver already running?)", args.port)
            return 1
        raise
    mgr.rescan()
    threading.Thread(target=hotplug_loop, args=(mgr, driver.stop, args.poll),
                     daemon=True).start()
    LOG.warning("ajazz-iot-driver listening on http://%s:%d", args.host, args.port)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        driver.stop.set()
        with mgr.cond:
            mgr.cond.notify_all()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
