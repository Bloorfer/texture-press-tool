#!/bin/bash
# Needs: npm install, npx playwright install chromium, pip install trimesh numpy scikit-image manifold3d mapbox_earcut networkx lxml
cd "$(dirname "$0")"; mkdir -p out/in; bad=0
python3 mk.py out >/dev/null && python3 head.py 110 out/in/head.stl >/dev/null && python3 head.py 300 out/in/headbig.stl >/dev/null || { echo "could not make the test models"; exit 1; }
run() { local n="$*"; if timeout 170 node "$@" > "out/${n// /_}.log" 2>&1 && ! grep -q FAIL "out/${n// /_}.log"; then echo "pass  $n"; else echo "FAIL  $n (see tests/out/${n// /_}.log)"; touch out/failed; fi; }
rm -f out/failed
batch() { while read -r l; do [ -n "$l" ] && run $l & done; wait; }
batch <<< $'core.test.mjs rest\ncore.test.mjs knob,box\nfiles.mjs\nseeds.mjs'
batch <<< $'blend.mjs\ncolor.mjs\nflip.mjs\nparts.mjs head 6 14\noffline.cjs'
batch <<< $'ui.cjs core\nui.cjs files\nui.cjs save'
batch <<< $'ui.cjs stamp\nui.cjs sizes\nui.cjs holes'
batch <<< $'lines.cjs\nshuf.cjs\nflip.cjs'
batch <<< $'split.cjs head\nsplit.cjs line\nsplit.cjs phone'
run split.cjs big
[ ! -e out/failed ] && echo "ALL PASS"
