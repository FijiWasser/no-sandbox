"""Give every local .js/.css link in the HTML pages a new ?v= version.

Run this before pushing a change, so browsers fetch the new files instead of
using old ones from their cache:  python tools/bump_version.py
"""
import re, time, pathlib

root = pathlib.Path(__file__).resolve().parent.parent
version = time.strftime('%Y%m%d%H%M')
for page in ['index.html', 'ljus.html', 'ljud.html']:
    p = root / page
    s = p.read_text(encoding='utf-8')
    s = re.sub(r'((?:src|href)="(?:js|css)/[^"?]+\.(?:js|css))(?:\?v=\d+)?"', r'\1?v=' + version + '"', s)
    p.write_text(s, encoding='utf-8')
print('version', version)
