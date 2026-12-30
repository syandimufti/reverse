#!/usr/bin/env bash
# Checks that WIKI.md names every source file and command, and nothing that is gone.
set -eu
cd "$(dirname "$0")/.."

failed=0
fail() {
	echo "ERROR $*"
	failed=1
}

for file in $(git ls-files --cached --others --exclude-standard -- src src-tauri/src src-tauri/tests | grep -E '\.(rs|tsx?|css)$'); do
	[ -e "$file" ] || continue
	case "$file" in
	src-tauri/tests/*) name=${file#src-tauri/tests/} ;;
	*) name=${file##*/} ;;
	esac
	grep -qF "\`$name\`" WIKI.md || fail "$file is not in WIKI.md"
done

for name in $(sed -n 's/^ *commands::\([a-z_]*\),$/\1/p' src-tauri/src/lib.rs); do
	grep -qF "\`$name\`" WIKI.md || fail "the command $name is not in WIKI.md"
done

for name in $(grep -oE '`[A-Za-z0-9_./-]+\.(rs|tsx?|css|json|toml|sh)`' WIKI.md | tr -d '`' | sort -u); do
	found=0
	for folder in . src src-tauri/src src-tauri/tests; do
		[ -e "$folder/$name" ] && found=1
	done
	[ "$found" -eq 1 ] || fail "WIKI.md names the missing file $name"
done

for name in $(grep -oE '`[A-Za-z_]+\(\)`' WIKI.md | tr -d '`()' | sort -u); do
	grep -rqE "(fn|function|const) $name\b" src src-tauri/src || fail "WIKI.md names the missing function $name()"
done

changed=$({
	git diff --name-only --relative origin/main -- .
	git ls-files --others --exclude-standard
} | sort -u)
if ! echo "$changed" | grep -qx 'WIKI.md'; then
	echo "$changed" | grep -E '^(src|src-tauri)/' | sed 's/^/REVIEW WIKI.md for /' || true
fi

[ "$failed" -eq 0 ] && echo "wiki-check: OK"
exit "$failed"
