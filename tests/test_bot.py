import subprocess
import sys
import unittest

class RetiredBotTests(unittest.TestCase):
    def test_legacy_reverse_scanner_is_blocked(self):
        result=subprocess.run([sys.executable,"bot.py"],capture_output=True,text=True)
        self.assertNotEqual(result.returncode,0)
        self.assertIn("reverse-direction scanner is retired",result.stderr)

if __name__=="__main__": unittest.main()
