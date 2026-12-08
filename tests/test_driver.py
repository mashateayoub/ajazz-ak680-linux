"""Unit tests for driver/ajazz_iot_driver.py (no hardware required).

Run: python3 -m unittest discover -s tests -v
"""

import base64
import http.client
import os
import struct
import sys
import tempfile
import threading
import time
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "driver"))
import ajazz_iot_driver as drv  # noqa: E402

# Report descriptors captured from an AK680 MAX 2.4 GHz dongle (3151:5026).
RD_IF0 = bytes.fromhex(
    "05010906a1010508150025011901290575019505910295039101050719e029e775019508"
    "810295088101150026ff0019002aff00750895068100c0")
RD_IF1 = bytes.fromhex(
    "050c0901a101850319002aff7f150026ff7f950175108100c005010980a101850219002a"
    "ff7f150026ff7f751095018100c005010906a101850105071500250119002977957875"
    "018102c005010902a10185060901a1000509150025011901290575019505810295038101"
    "050116018026ff7f093009317510950281061581257f0938750895018106050c0a380295"
    "018106c0c006ffff0901a10185050901150026ff007508951f8102c0")
RD_IF2 = bytes.fromhex("06ffff0902a10109021580257f95407508b102c0")


class ProtobufTests(unittest.TestCase):
    def test_roundtrip_scalars(self):
        msg = (drv.pb_str(1, "/dev/hidraw4") + drv.pb_bytes(2, b"\x8f\x00")
               + drv.pb_uint(3, 1) + drv.pb_uint(4, 2))
        p = drv.pb_parse(msg)
        self.assertEqual(drv.pb_get_str(p, 1), "/dev/hidraw4")
        self.assertEqual(drv.pb_get(p, 2), b"\x8f\x00")
        self.assertEqual(drv.pb_get(p, 3), 1)
        self.assertEqual(drv.pb_get(p, 4), 2)

    def test_defaults_are_omitted(self):
        self.assertEqual(drv.pb_uint(1, 0) + drv.pb_bool(2, False) + drv.pb_str(3, ""), b"")

    def test_negative_int32_is_ten_byte_varint(self):
        enc = drv.pb_uint(4, -1)
        self.assertEqual(enc, bytes([0x20]) + b"\xff" * 9 + b"\x01")

    def test_uint32_high_bit(self):
        enc = drv.pb_uint(5, 0x80000943)
        self.assertEqual(drv.pb_get(drv.pb_parse(enc), 5), 0x80000943)

    def test_empty_submessage_is_present(self):
        self.assertEqual(drv.pb_msg(1, b""), b"\x0a\x00")


class ChecksumTests(unittest.TestCase):
    def test_bit7(self):
        p = drv.apply_checksum(bytearray([0xF1] + [0] * 63), drv.CHECKSUM_BIT7)
        self.assertEqual(p[7], (~0xF1) & 0xFF)
        self.assertEqual(sum(p[0:8]) & 0xFF, 0xFF)

    def test_bit8(self):
        p = drv.apply_checksum(bytearray([0x06, 1, 2, 3, 4, 5, 6, 7] + [0] * 56),
                               drv.CHECKSUM_BIT8)
        self.assertEqual(p[8], (~sum([0x06, 1, 2, 3, 4, 5, 6, 7])) & 0xFF)
        self.assertEqual(p[7], 7)  # BIT8 must not touch byte 7

    def test_none(self):
        p = bytearray(range(64))
        self.assertEqual(drv.apply_checksum(bytearray(p), drv.CHECKSUM_NONE), p)


class DescriptorTests(unittest.TestCase):
    def test_vendor_feature_interface(self):
        cols, uses_ids = drv.parse_report_descriptor(RD_IF2)
        self.assertFalse(uses_ids)
        self.assertEqual(len(cols), 1)
        self.assertEqual((cols[0].usage_page, cols[0].usage), (0xFFFF, 0x02))
        self.assertEqual(cols[0].feature_bits, {0: 512})

    def test_multi_collection_report_ids(self):
        cols, uses_ids = drv.parse_report_descriptor(RD_IF1)
        self.assertTrue(uses_ids)
        by_usage = {(c.usage_page, c.usage): c.report_ids for c in cols}
        self.assertEqual(by_usage[(0xFFFF, 0x01)], {5})   # vendor events only
        self.assertEqual(by_usage[(0x0001, 0x06)], {1})   # keyboard (never forwarded)
        self.assertEqual(by_usage[(0x0001, 0x02)], {6})   # mouse
        self.assertEqual(by_usage[(0x000C, 0x01)], {3})

    def test_boot_keyboard(self):
        cols, uses_ids = drv.parse_report_descriptor(RD_IF0)
        self.assertFalse(uses_ids)
        self.assertEqual((cols[0].usage_page, cols[0].usage), (0x0001, 0x06))


class DeviceTableTests(unittest.TestCase):
    def test_parse_sections(self):
        text = (
            "support = [\n"
            "  { vid = 0x3151, pid = 0x5026, usage = 0x2, usage_page = 0xffff, "
            "interface_number = 2, dongle_common = true },\n"
            "  { vid = 0x3151, pid = 0x5027, usage = 0x202, usage_page = 0xff55, "
            "interface_number = -1, ble = true },\n"
            "]\n\nboot = [\n"
            "  { vid = 0x3151, pid = 0x5028, usage = 0x1, usage_page = 0xff01, "
            "interface_number = -1 },\n"
            "]\n\nvender = [\n  { usage = 0x1, usage_page = 0xffff, interface_number = 1 },\n]\n")
        with tempfile.NamedTemporaryFile("w", suffix=".toml", delete=False) as f:
            f.write(text)
        try:
            t = drv.load_device_table(f.name)
        finally:
            os.unlink(f.name)
        self.assertEqual([s.kind for s in t], ["support", "support", "boot", "vender"])
        self.assertTrue(t[0].dongle_common)
        self.assertEqual(t[1].interface_number, -1)
        self.assertTrue(t[1].ble)
        self.assertIsNone(t[3].vid)


class DongleStatusTests(unittest.TestCase):
    def test_keyboard_slot_from_real_reply(self):
        # captured from an AK680 MAX dongle (3151:5026) with the keyboard awake
        st = drv.DongleState()
        st.update(bytes.fromhex("01376400010101") + bytes(57))
        self.assertTrue(st.keyboard.present)
        self.assertTrue(st.keyboard.online)
        self.assertEqual(st.keyboard.battery, 0x37)
        self.assertFalse(st.mouse.present)
        self.assertTrue(st.reply_ready)

    def test_mouse_slot(self):
        st = drv.DongleState()
        st.update(bytes([1, 0, 80, 1, 0, 0, 2]) + bytes(57))
        self.assertFalse(st.keyboard.present)
        self.assertTrue(st.mouse.present and st.mouse.online)
        self.assertEqual(st.mouse.battery, 80)
        self.assertFalse(st.reply_ready)

    def test_offline_keyboard(self):
        st = drv.DongleState()
        st.update(bytes([0, 40, 100, 1, 1, 1, 1]) + bytes(57))
        self.assertTrue(st.keyboard.present)
        self.assertFalse(st.keyboard.online)

    def test_select_codes_match_binary_table(self):
        table = 0x0D050A
        for slot, dangle in enumerate((drv.DANGLE_KEYBOARD, drv.DANGLE_MOUSE, drv.DANGLE_NONE)):
            self.assertEqual(drv.DONGLE_SELECT_CODE[dangle], (table >> (8 * slot)) & 0xFF)


class FakeDongleManager(drv.DeviceManager):
    """Simulates the dongle protocol at the feature-report level."""

    def __init__(self):
        super().__init__([])
        self.log = []
        self.buf = bytes(64)
        self.pending = None
        self.busy_polls = 0

    def send_feature(self, path, msg, checksum):
        payload = drv.apply_checksum(bytearray(msg[:64]) + bytearray(64 - len(msg[:64])), checksum)
        self.log.append(bytes(payload[:2]) if payload[0] == 0xF6 else bytes(payload[:1]))
        cmd = payload[0]
        if cmd == 0xF7:
            ready = 0 if self.busy_polls > 0 else 1
            self.busy_polls = max(0, self.busy_polls - 1)
            self.buf = bytes([1, 54, 100, 0, 1, ready, 1]) + bytes(57)
        elif cmd == 0xFC:
            self.buf = self.pending or bytes(64)
        elif cmd in (0xF6, 0xFE):
            pass
        else:
            self.pending = bytes([cmd, 0x27, 0x09]) + bytes(61) if cmd == 0x8F else bytes(payload)
            self.busy_polls = 2

    def read_feature(self, path):
        return self.buf

    def handle(self, path):
        class H:
            lock = threading.RLock()
        return H()


class DongleFlowTests(unittest.TestCase):
    def make(self):
        m = FakeDongleManager()
        dev = drv.Device(drv.HidNode("/dev/hidrawX", 3, 0x3151, 0x5026, 2, [], False, "dg"),
                         drv.DevSpec(vid=0x3151, pid=0x5026, usage=2, usage_page=0xFFFF,
                                     dongle_common=True))
        dev.dongle = drv.DongleState()
        m.devices[dev.path] = dev
        return m, dev

    def test_identify_reads_flagged_id(self):
        m, dev = self.make()
        self.assertTrue(m.poll_dongle(dev))
        self.assertEqual(dev.dongle.keyboard.id, 2343)
        pb = drv.pb_parse(m.device_list_pb(0))
        dc = drv.pb_parse(drv.pb_get(drv.pb_parse(pb[1][0]), 2))
        self.assertEqual(drv.pb_get(dc, 5), 0x80000000 | 2343)
        self.assertIn(b"\xf6\x0a", m.log)       # keyboard slot selected
        self.assertIn(b"\xfe", m.log)           # [0xFE, 0x40] prepare

    def test_send_then_read_goes_through_fetch(self):
        m, dev = self.make()
        m.send(dev.path, bytes([0x87]), drv.CHECKSUM_BIT7, drv.DANGLE_KEYBOARD)
        reply = m.read(dev.path)
        self.assertEqual(reply[0], 0x87)
        self.assertEqual(m.log[-1], b"\xfc")
        self.assertFalse(dev.awaiting_reply)

    def test_offline_target_raises(self):
        m, dev = self.make()
        orig = m.send_feature

        def offline(path, msg, checksum):
            orig(path, msg, checksum)
            if msg[0] == 0xF7:
                m.buf = bytes([0, 54, 100, 1, 1, 1, 1]) + bytes(57)  # keyboard asleep
        m.send_feature = offline
        with self.assertRaises(drv.DeviceNotOnline):
            old = drv.DONGLE_ONLINE_INTERVAL
            drv.DONGLE_ONLINE_INTERVAL = 0
            try:
                m.send(dev.path, b"\x87", drv.CHECKSUM_BIT7, drv.DANGLE_KEYBOARD)
            finally:
                drv.DONGLE_ONLINE_INTERVAL = old


class FakeHandle:
    def close(self):
        pass


class FakeManager(drv.DeviceManager):
    """Device manager with no hardware: records sends, returns canned reads."""

    def __init__(self):
        super().__init__([])
        self.sent = []

    def rescan(self):
        return False

    def send(self, path, msg, checksum, dangle):
        self.sent.append((path, bytes(msg), checksum, dangle))

    def read(self, path):
        return bytes([0x8F, 0x43, 0x09]) + bytes(61)


class GrpcWebTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.mgr = FakeManager()
        drv.GrpcWebHandler.driver = drv.Driver(cls.mgr, drv.KvStore(cls.tmp.name))
        cls.srv = drv.Server(("127.0.0.1", 0), drv.GrpcWebHandler)
        cls.port = cls.srv.server_address[1]
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        drv.GrpcWebHandler.driver.stop.set()
        cls.srv.shutdown()
        cls.srv.server_close()
        cls.tmp.cleanup()

    def call(self, method, payload=b"", text=True):
        body = drv.grpc_frame(payload)
        ctype = "application/grpc-web-text" if text else "application/grpc-web+proto"
        if text:
            body = base64.b64encode(body)
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        c.request("POST", f"/driver.DriverGrpc/{method}", body,
                  {"Content-Type": ctype, "X-Grpc-Web": "1", "Origin": "file://"})
        r = c.getresponse()
        data = r.read()
        c.close()
        self.assertEqual(r.status, 200)
        self.assertEqual(r.getheader("Access-Control-Allow-Origin"), "file://")
        if text:
            data = base64.b64decode(data)
        frames = []
        i = 0
        while i < len(data):
            flag, ln = data[i], struct.unpack(">I", data[i + 1:i + 5])[0]
            frames.append((flag, data[i + 5:i + 5 + ln]))
            i += 5 + ln
        return frames

    def test_preflight(self):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        c.request("OPTIONS", "/driver.DriverGrpc/sendMsg", headers={
            "Origin": "file://", "Access-Control-Request-Headers": "content-type,x-grpc-web"})
        r = c.getresponse()
        r.read()
        c.close()
        self.assertEqual(r.status, 204)
        self.assertIn("x-grpc-web", r.getheader("Access-Control-Allow-Headers"))

    def test_send_msg_passes_fields(self):
        req = (drv.pb_str(1, "/dev/hidraw4") + drv.pb_bytes(2, b"\x8f")
               + drv.pb_uint(3, drv.CHECKSUM_BIT7) + drv.pb_uint(4, drv.DANGLE_KEYBOARD))
        frames = self.call("sendMsg", req)
        self.assertEqual(frames[0], (0, b""))  # ResSend{err:""}
        self.assertEqual(frames[-1][0], 0x80)
        self.assertIn(b"grpc-status:0", frames[-1][1])
        self.assertEqual(self.mgr.sent[-1], ("/dev/hidraw4", b"\x8f", 0, 1))

    def test_read_msg_binary_mode(self):
        frames = self.call("readMsg", drv.pb_str(1, "/dev/hidraw4"), text=False)
        res = drv.pb_parse(frames[0][1])
        self.assertEqual(drv.pb_get(res, 2)[:3], b"\x8f\x43\x09")

    def test_db_roundtrip(self):
        self.call("insertDb", drv.pb_str(1, "cfg") + drv.pb_bytes(2, b"k1") + drv.pb_bytes(3, b"v1"))
        self.call("insertDb", drv.pb_str(1, "cfg") + drv.pb_bytes(2, b"k0") + drv.pb_bytes(3, b"v0"))
        item = drv.pb_parse(self.call("getItemFromDb", drv.pb_str(1, "cfg") + drv.pb_bytes(2, b"k1"))[0][1])
        self.assertEqual(drv.pb_get(item, 1), b"v1")
        keys = drv.pb_parse(self.call("getAllKeysFromDb", drv.pb_str(1, "cfg"))[0][1])
        vals = drv.pb_parse(self.call("getAllValuesFromDb", drv.pb_str(1, "cfg"))[0][1])
        self.assertEqual(keys[1], [b"k0", b"k1"])
        self.assertEqual(vals[1], [b"v0", b"v1"])
        self.call("deleteItemFromDb", drv.pb_str(1, "cfg") + drv.pb_bytes(2, b"k0"))
        keys = drv.pb_parse(self.call("getAllKeysFromDb", drv.pb_str(1, "cfg"))[0][1])
        self.assertEqual(keys[1], [b"k1"])

    def test_foreign_origin_rejected(self):
        for method in ("POST", "OPTIONS"):
            c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
            c.request(method, "/driver.DriverGrpc/sendMsg", base64.b64encode(drv.grpc_frame(b"")),
                      {"Content-Type": "application/grpc-web-text", "Origin": "https://evil.example"})
            r = c.getresponse()
            r.read()
            c.close()
            self.assertEqual(r.status, 403)

    def test_stream_sends_device_list_then_stops_on_disconnect(self):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        c.request("POST", "/driver.DriverGrpc/watchDevList", base64.b64encode(drv.grpc_frame(b"")),
                  {"Content-Type": "application/grpc-web-text", "Origin": "file://"})
        r = c.getresponse()
        self.assertEqual(r.status, 200)
        line = r.fp.readline()           # first chunk size
        data = base64.b64decode(r.fp.read(int(line, 16)))
        self.assertEqual(data[0], 0)     # a data frame (DeviceList)
        self.assertEqual(self.mgr.clients, 1)
        self.mgr.handles["/dev/hidrawX"] = FakeHandle()
        c.close()
        for _ in range(40):              # stream thread must notice the disconnect
            if self.mgr.clients == 0:
                break
            time.sleep(0.1)
        # last UI gone: the stream ended and the driver let go of the keyboard
        # (so a WebHID app can use it)
        self.assertEqual(self.mgr.clients, 0)
        self.assertEqual(self.mgr.handles, {})

    def test_hotplug_loop_idle_without_ui(self):
        mgr = FakeManager()
        calls = []
        mgr.rescan = lambda: calls.append(1) or False
        stop = threading.Event()
        t = threading.Thread(target=drv.hotplug_loop, args=(mgr, stop, 0.01))
        t.start()
        time.sleep(0.05)
        self.assertEqual(calls, [], "idle driver must not touch HID")
        mgr.clients = 1                  # official UI connected: polling resumes
        time.sleep(0.05)
        stop.set()
        t.join(1)
        self.assertTrue(calls)

    def test_version(self):
        res = drv.pb_parse(self.call("getVersion")[0][1])
        self.assertEqual(drv.pb_get_str(res, 1), drv.DRIVER_VERSION)

    def test_unknown_method(self):
        frames = self.call("noSuchThing")
        self.assertIn(b"grpc-status:12", frames[-1][1])

    def test_device_list_stream_first_message(self):
        dev = drv.Device(drv.HidNode("/dev/hidraw9", 3, 0x3151, 0x502F, 2, [], False, "kb"),
                         drv.DevSpec(vid=0x3151, pid=0x502F, usage=2, usage_page=0xFFFF))
        dev.id = 2371
        dongle = drv.Device(drv.HidNode("/dev/hidraw4", 3, 0x3151, 0x5026, 2, [], False, "dg"),
                            drv.DevSpec(vid=0x3151, pid=0x5026, usage=2, usage_page=0xFFFF,
                                        dongle_common=True))
        dongle.dongle = drv.DongleState()
        dongle.dongle.keyboard.id = 2371
        dongle.dongle.keyboard.online = True
        dongle.dongle.keyboard.battery = 80
        self.mgr.devices = {dev.path: dev, dongle.path: dongle}
        pb = drv.pb_parse(self.mgr.device_list_pb(0))
        self.assertEqual(len(pb[1]), 2)
        d0 = drv.pb_parse(drv.pb_get(drv.pb_parse(pb[1][0]), 1))
        self.assertEqual(drv.pb_get(d0, 4), 2371)
        self.assertEqual(drv.pb_get_str(d0, 3), "/dev/hidraw9")
        dc = drv.pb_parse(drv.pb_get(drv.pb_parse(pb[1][1]), 2))
        self.assertEqual(drv.pb_get(dc, 5), 0x80000000 | 2371)
        kb_status = drv.pb_parse(drv.pb_get(drv.pb_parse(drv.pb_get(dc, 1)), 2))
        self.assertEqual(drv.pb_get(kb_status, 1), 80)
        self.assertEqual(drv.pb_get(drv.pb_parse(drv.pb_get(dc, 2)), 1), b"")  # mouse: empty
        self.mgr.devices = {}


if __name__ == "__main__":
    unittest.main()
