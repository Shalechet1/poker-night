#!/bin/bash
# runs the five independent checks side by side
cd "$(dirname "$0")"; o=${1:-$(mktemp -d)}
node e2e.js $1 >$o/a.log 2>&1 & a=$!; node sync.js >$o/b.log 2>&1 & b=$!; node --test logic.test.js >$o/c.log 2>&1 & c=$!
node keyboard.js $1 >$o/d.log 2>&1 & d=$!
node cloud.js $1 >$o/e.log 2>&1 & e=$!
for x in "$a a" "$b b" "$c c" "$d d" "$e e"; do set -- $x; wait $1 && echo "$2 ok" || { echo "$2 FAILED"; grep -E 'Error|not ok|expected|actual|e2e.js|sync.js|cloud.js|waiting' $o/$2.log | head -12; }; done
