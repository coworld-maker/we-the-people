"""Turn a roll-call list like "315-322,324" into a JSON array for the
sync-congress-votes `rolls` field. Reads ROLLS_INPUT (a workflow input, passed
via env so it is never interpolated into shell). Prints [] when blank.

Usage: python3 parse_rolls.py <max_rolls>
"""
import json
import os
import re
import sys

max_rolls = int(sys.argv[1])
s = os.environ.get('ROLLS_INPUT', '').replace(' ', '')
if not s:
    print('[]')
    sys.exit()
if not re.fullmatch(r'\d+(-\d+)?(,\d+(-\d+)?)*', s):
    sys.exit(f'rolls must look like 315-322,324 (got {s!r})')
out = []
for part in s.split(','):
    a, _, b = part.partition('-')
    lo, hi = int(a), int(b or a)
    if hi < lo:
        sys.exit(f'bad range {part!r}')
    out += range(lo, hi + 1)
out = sorted(set(out))
if len(out) > max_rolls:
    sys.exit(f'{len(out)} rolls; at most {max_rolls} per run — split into batches')
print(json.dumps(out))
