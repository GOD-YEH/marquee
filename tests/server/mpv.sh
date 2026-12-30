#!/bin/sh
# The real mpv, on a machine without a screen or speakers (player.test.ts).
exec mpv --no-config --vo=null --ao=null "$@"
