"""Run with python3 pipelines/invisible-ocean/test_profiles.py."""
import sys
import unittest
from collections import Counter
from pathlib import Path
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from build_invisible_ocean import levels


class ProfileTests(unittest.TestCase):
    def setUp(self):
        self.data = {}
        for key, values, error in [
            ('PRES', [8, 2, 13, 200, 249], 2),
            ('TEMP', [20, 21, 19, 14, 13], .002),
            ('PSAL', [35, 34, 35, 36, 36], .01),
        ]:
            self.data[key + '_ADJUSTED'] = values
            self.data[key + '_ADJUSTED_QC'] = [b'11111']
            self.data[key + '_ADJUSTED_ERROR'] = [error] * len(values)
        self.file = Mock()
        self.file.row.side_effect = lambda key, i: self.data[key]

    def test_keeps_shallowest_paired_level_per_bin(self):
        self.assertEqual(levels(self.file, 0, Counter()), [[2, 21, 34], [13, 19, 35], [200, 14, 36]])

    def test_never_pairs_values_from_different_levels(self):
        self.data['TEMP_ADJUSTED_QC'] = [b'21111']
        self.data['PSAL_ADJUSTED_QC'] = [b'14111']
        self.data['PRES_ADJUSTED_ERROR'][2] = 99999
        self.data['PSAL_ADJUSTED'][3] = 99999
        self.data['TEMP_ADJUSTED'][4] = float('nan')
        self.assertEqual(levels(self.file, 0, Counter()), [])


if __name__ == '__main__':
    unittest.main()
