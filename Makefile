# nidhi — the loop, in one place.
#
#   make check     the suites, the build, the integrity checks and the claims gate
#   make browser   the four browser suites (needs a Chrome; see CONTRIBUTING)
#   make build     the single file, dist/index.html
#   make serve     the app on http://localhost:8080/play/
#
# PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.

.PHONY: check browser build serve help

help:
	@echo "make check    — suites, build, integrity, claims gate"
	@echo "make browser  — the four browser suites"
	@echo "make build    — write dist/index.html"
	@echo "make serve    — serve the app at http://localhost:8080/play/"

check:
	bash tools/run-tests.sh

browser:
	node tools/e2e.js
	node tools/e2e-sync.js
	node tools/e2e-pwa.js
	node tools/e2e-lm.js

build:
	python3 tools/build.py --src play/index.html --out dist/index.html

serve:
	python3 -m http.server 8080
