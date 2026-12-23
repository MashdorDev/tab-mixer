#!/bin/sh
# Runs the suite in headless Firefox. Creates tests/.venv on the first run and whenever
# requirements.txt changes. Arguments go to pytest: run.sh -k popup, run.sh --youtube
# TABMX_EXT=/path/to/checkout run.sh tests another copy of the extension.
# One test file per area; helpers.py has the browser, popup and probe calls they share.
set -e
cd "$(dirname "$0")"
if ! cmp -s requirements.txt .venv/requirements.txt; then
	python3 -m venv .venv
	.venv/bin/pip install -q -r requirements.txt
	cp requirements.txt .venv/requirements.txt
fi
exec .venv/bin/python -m pytest "$@"
