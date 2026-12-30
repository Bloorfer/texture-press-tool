#!/bin/bash
# Needs: npm install, npx playwright install chromium, pip install trimesh numpy scikit-image manifold3d mapbox_earcut networkx lxml
cd "$(dirname "$0")"; mkdir -p out/in; bad=0
python3 mk.py out >/dev/null && python3 head.py 110 out/in/head.stl >/dev/null && python3 head.py 300 out/in/headbig.stl >/dev/null && python3 lizard.py 0.7 out/in/ >/dev/null && python3 whale.py out/in/ >/dev/null || { echo "could not make the test models"; exit 1; }
run() { local n="$*"; if timeout 170 node "$@" > "out/${n// /_}.log" 2>&1 && ! grep -q FAIL "out/${n// /_}.log"; then echo "pass  $n"; else echo "FAIL  $n (see tests/out/${n// /_}.log)"; touch out/failed; fi; }
export -f run; rm -f out/failed
# five at a time, longest first
xargs -P 5 -I{} bash -c 'run {}' <<'LIST'
split.cjs big
cut.cjs lizard
ui.cjs core
ui.cjs files
ui.cjs save
ui.cjs stamp
ui.cjs sizes
ui.cjs holes
cut.cjs parts
cut.cjs gap
cut.cjs phone
cut.cjs whale
cut.cjs paint
cut.cjs grow
cut.cjs turn
cut.cjs bed
thread.cjs new
fil.cjs
many.cjs
smooth.cjs
project.cjs
thread.cjs there
thread.cjs screw
nowasm.cjs
split.cjs head
split.cjs line
split.cjs phone
lines.cjs
shuf.cjs
flip.cjs
offline.cjs
blend.mjs
color.mjs
flip.mjs
parts.mjs head 6 14
core.test.mjs rest
core.test.mjs knob,box
files.mjs
seeds.mjs
newpat.mjs
joints.mjs
lizard.mjs
whale.mjs
curved.mjs
loop.mjs
thread.mjs
LIST
[ ! -e out/failed ] && echo "ALL PASS"
