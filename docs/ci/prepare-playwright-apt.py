#!/usr/bin/env python3
"""Exclude the unrelated Microsoft package feed only on disposable GitHub Ubuntu runners."""
import os
import pathlib
import re

if os.environ.get("GITHUB_ACTIONS") != "true" or os.environ.get("RUNNER_OS") != "Linux":
    raise SystemExit("This helper is restricted to GitHub Linux runners")

url = "https://packages.microsoft.com/ubuntu/24.04/prod"
pattern = re.compile(r"(?<!\S)" + re.escape(url) + r"/?(?=\s|$)")
root = pathlib.Path("/etc/apt/sources.list.d")
paths = [pathlib.Path("/etc/apt/sources.list"), *root.glob("*.list"), *root.glob("*.sources")]
for path in paths:
    if not path.is_file():
        continue
    old = path.read_text()
    if path.suffix == ".sources":
        # Deb822: disable a stanza only if its URI list contains exclusively this feed.
        # Refuse mixed feeds instead of silently changing unrelated package sources.
        chunks = re.split(r"(\n\s*\n)", old)
        for i in range(0, len(chunks), 2):
            stanza = chunks[i]
            found = re.search(r"(?mi)^URIs:[ \t]*([^\n]*(?:\n[ \t]+[^\n]*)*)", stanza)
            if not found:
                continue
            uris = found.group(1).split()
            if not any(u.rstrip("/") == url for u in uris):
                continue
            if any(u.rstrip("/") != url for u in uris):
                raise SystemExit(f"Mixed Microsoft and unrelated URIs in {path}; manual review required")
            if re.search(r"(?mi)^Enabled:", stanza):
                stanza = re.sub(r"(?mi)^Enabled:[^\n]*", "Enabled: no", stanza)
            else:
                stanza = stanza.rstrip("\n") + "\nEnabled: no\n"
            chunks[i] = stanza
        new = "".join(chunks)
    else:
        new = "".join(
            "# Disabled for Chromium CI: " + line
            if re.match(r"^\s*deb(?:-src)?\s", line) and pattern.search(line)
            else line
            for line in old.splitlines(keepends=True)
        )
    if new != old:
        path.write_text(new)
        print(f"Excluded unrelated Microsoft package feed in {path.name}")
# Ubuntu package repositories, signing and Playwright dependencies remain mandatory.
