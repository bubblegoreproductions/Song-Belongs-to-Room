#!/bin/sh
# Double-click to open THE ROOM REMEMBERS on this Mac (and on your iPhone over home Wi-Fi).
# Close this Terminal window, or press Control-C, to stop.
cd "$(dirname "$0")"
(sleep 1.2; open "http://localhost:8080/") &
exec python3 tools/rr.py serve --port 8080
