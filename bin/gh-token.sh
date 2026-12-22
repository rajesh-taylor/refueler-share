#!/bin/bash
# gh-token.sh — run ONE command with Share's narrow GitHub token from the macOS Keychain
# (Share-Snags-4, 22 Dec 2026). The same idea as cf-token.sh.
#
#   bin/gh-token.sh bin/ship-app.sh          # a ship
#   bin/gh-token.sh gh run list              # any gh command
#   bin/gh-token.sh git push                 # git asks gh for the token, so this uses it too
#
# A fine-grained token for refueler-share, refueler-io and refueler-mcp only:
#   Contents write · Pull requests write · Workflows write · Actions read ·
#   Administration read (never write: that could switch the tag and branch rules off).
# It ends at midnight as Thu 15 April 2027 begins: make its replacement by Wed 14 April.
# Other repos (toothache, legend, nutpub…) are refused: push those without this script.
#
# The token lives in the Keychain item "refueler-gh" and is passed only to that command's
# environment (GH_TOKEN), never in argv, a file or the shell. gh's own sign-in is left alone.
# Store or replace it (hidden prompt; paste the token):
#   security add-generic-password -U -a "$USER" -s refueler-gh -T "" -w
set -euo pipefail

die() { echo "gh-token: $*" >&2; exit 2; }

[ $# -ge 1 ] || die "usage: gh-token.sh <command…>"
command -v security >/dev/null || die "macOS Keychain (security) not found — this runs on Rajesh's Mac only"

token="$(security find-generic-password -a "$USER" -s refueler-gh -w 2>/dev/null)" \
  || die "no Keychain item refueler-gh — see the header of this file"
case "$token" in github_pat_*) ;; *) die "Keychain item refueler-gh is not a fine-grained token (github_pat_…)";; esac

GH_TOKEN="$token" exec "$@"
