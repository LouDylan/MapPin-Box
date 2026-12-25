"""Exercise the standalone location CLI without opening a device."""

from contextlib import redirect_stderr
from io import StringIO
import unittest

from location import parse_args


class LocationArgumentsTests(unittest.TestCase):
    def test_named_examples_and_aliases(self):
        for name, label in [("上海", "上海市中心"), ("hongqiao", "上海虹桥站"),
                            ("London", "伦敦大本钟"), ("东京涩谷", "东京涩谷")]:
            with self.subTest(name=name):
                args = parse_args(["set", name, "--seconds", "15"])
                self.assertEqual(args.place, label)
                self.assertEqual(args.seconds, 15)
        self.assertEqual(parse_args(["set", "london"]).longitude, -0.1246)

    def test_missing_unknown_and_legacy_positional_values_fail_closed(self):
        for extra in ([], ["unknown"], ["31.2304"], ["31.2304", "121.4737"], ["上海", "0"]):
            with self.subTest(extra=extra), redirect_stderr(StringIO()), self.assertRaises(SystemExit) as error:
                parse_args(["set", *extra])
            self.assertEqual(error.exception.code, 2)

    def test_restore_and_check_do_not_require_places(self):
        self.assertEqual(parse_args(["clear"]).transport, "usb")
        self.assertEqual(parse_args(["clear", "--transport", "wifi"]).transport, "wifi")
        self.assertTrue(parse_args(["check", "--prepare"]).prepare)
        with redirect_stderr(StringIO()), self.assertRaises(SystemExit):
            parse_args(["clear", "东京"])
