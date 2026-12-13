#!/usr/bin/env bash
# Which parts of the tree a push or a pull request changed, as one true/false flag per part.
#
# Every job that is not worth running for every commit reads one of these: the tests, the sidecar,
# the three listener apps, the Stream Deck plugin, the codegen check, the images and which of the images a pull request builds. The rules live here rather than in the
# workflows so that there is one list, and so that it can be run by hand against real history:
#
#     BASE=<commit> HEAD_REF=<commit> .github/scripts/changes.sh
#
# It FAILS OPEN. No usable base commit (a manual run, a new branch, a force push, a shallow fetch)
# turns every flag on, because guessing wrong the other way is a broken build merged behind a green
# check, or a release that quietly published nothing. A release turns every flag on as well, but in
# `release.yml` rather than here, because only that workflow knows a push is one: the one build
# nobody checked should not be the one that gets a version number.
#
# A flag is also turned on by a change to the workflow that runs its jobs, since a change to how a
# thing is built is a change to that thing. A change to this script or to `changes.yml` turns on
# everything.

set -euo pipefail

FLAGS="tree node generated sidecar android desktop ios streamdeck image variants apple"
HEAD_REF="${HEAD_REF:-HEAD}"

emit() {
    echo "$1=$2"
    if [ -n "${GITHUB_OUTPUT:-}" ]; then
        echo "$1=$2" >> "$GITHUB_OUTPUT"
    fi
}

everything() {
    echo "$1"
    for flag in $FLAGS; do
        emit "$flag" true
    done
    exit 0
}

zero="0000000000000000000000000000000000000000"
if [ -z "${BASE:-}" ] || [ "$BASE" = "$zero" ] || ! git cat-file -e "${BASE}^{commit}" 2>/dev/null; then
    everything "No usable base commit, so running everything."
fi

if ! changed="$(git diff --name-only "$BASE" "$HEAD_REF")"; then
    everything "Could not diff ${BASE} against ${HEAD_REF}, so running everything."
fi

echo "$(printf '%s\n' "$changed" | grep -c . || true) files changed since ${BASE}."

# The first changed file matching INCLUDE and not matching EXCLUDE, or nothing. Both are extended
# regular expressions over repository paths, and EXCLUDE may be empty.
first() {
    local include="$1" exclude="${2:-}"
    local matches
    matches="$(printf '%s\n' "$changed" | grep -E "$include" || true)"
    if [ -n "$exclude" ]; then
        matches="$(printf '%s\n' "$matches" | grep -Ev "$exclude" || true)"
    fi
    printf '%s\n' "$matches" | grep -m1 . || true
}

flag() {
    local name="$1" hit
    hit="$(first "$2" "${3:-}")"
    if [ -n "$hit" ]; then
        echo "  $name: yes, for $hit"
        emit "$name" true
    else
        echo "  $name: no"
        emit "$name" false
    fi
}

if [ -n "$(first '^\.github/(scripts/changes\.sh|workflows/(changes|pr|release)\.yml)$')" ]; then
    everything "The change detection or a workflow that calls it changed, so running everything."
fi

# The listener apps' generated SDKs live under `packages/` beside the station's own packages, but
# nothing the station builds, tests or ships reads them.
listener_sdks='^packages/(sdk-kotlin|sdk-csharp|sdk-swift)/'
build_yml='^\.github/workflows/build\.yml$'

# Anything but prose. Markdown feeding the website is not prose here: the site's own pages, and the
# six files it copies in, are checked by building it.
site_inputs='^(apps/site/|deploy/README\.md$|deploy/install\.sh$|docs/licensing\.md$|CONTRIBUTING\.md$|packages/plugin-sdk/README\.md$|apps/android/PRIVACY\.md$)'
if [ -n "$(first "$site_inputs")" ]; then
    flag tree "$site_inputs"
else
    flag tree '.' '^(docs/|\.claude/|LICENSE$)|\.md$'
fi

# The TypeScript workspace the test suite covers, the root config that shapes it, and the release
# scripts, whose tests the root config also runs. And the example plugin, which is outside the
# workspace on purpose and is built and loaded by a job of its own under this same flag. The Stream
# Deck plugin is in it too: unlike the three listener apps it is TypeScript, and its tests run in the
# same root suite, so a commit touching only that app has something for them to say. So is the
# website, whose community pages parse a catalogue it fetches, for the same reason; its Markdown is
# still prose here and runs nothing.
flag node "^(apps/api/|apps/web/|apps/streamdeck/|apps/site/|plugins/|packages/|examples/|scripts/|package\.json$|pnpm-lock\.yaml$|pnpm-workspace\.yaml$|turbo\.json$|vitest\.config\.ts$)|${build_yml}" "${listener_sdks}|\.md$"

# Everything `pnpm codegen` reads or writes: the contracts, permissions and migrations under
# `apps/api`, the four SDKs, the website's API reference and spec, and the tool versions. Also the
# migration order check that job runs first, so a change to the check runs it.
flag generated "^(apps/api/|packages/(sdk|sdk-kotlin|sdk-csharp|sdk-swift)/|apps/site/docs/api-reference/|apps/site/static/|\.github/scripts/migration\.order\.sh$|package\.json$|pnpm-lock\.yaml$)|${build_yml}"

flag sidecar "^analysis/|${build_yml}" '\.md$'
flag android "^(apps/android/|packages/sdk-kotlin/)|${build_yml}"
flag desktop "^(apps/desktop/|packages/sdk-csharp/)|${build_yml}"
flag ios "^(apps/ios/|packages/sdk-swift/)|${build_yml}"
# The Stream Deck plugin's own job, which validates and packs what the Stream Deck app would install.
# Its build and tests are `node`'s above; this is only the part nothing else checks.
flag streamdeck "^apps/streamdeck/|${build_yml}"

# What the Dockerfile copies in, less what `.dockerignore` keeps out: the station's workspace, the
# audio chain, the sidecar, the pads and the image's own config, and the workflow and the script that
# choose where its bases come from. Tests and prose change nothing in it.
flag image "^(Dockerfile$|\.dockerignore$|docker/|stream/|nginx/snippets/|analysis/|assets/|apps/api/|apps/web/|plugins/|packages/|package\.json$|pnpm-lock\.yaml$|pnpm-workspace\.yaml$|turbo\.json$|\.github/workflows/images\.yml$|\.github/scripts/base-images\.sh$)" "${listener_sdks}|/tests/|\.md$"

# Whether a pull request builds all three variants or `slim` alone. The variants differ only in what
# the Dockerfile lays down around the station's own tree: the speech server and the database, and the
# supervisor's services trimmed to match. Nothing under `apps/`, `packages/` or `plugins/` can build
# in one variant and break in another, so `slim` proves a change to them and the other two are
# builds nobody learns anything from. This names what could: the Dockerfile and its ignore file, the
# image's own config and rootfs, the audio chain and the sidecar, which the final stage copies in,
# and the workflow that builds them, with the script naming their bases. It is wider than strictly needed on purpose, because building
# two images too many costs minutes and building one too few merges a variant that does not build.
# Every push to main builds all three whatever this says.
flag variants "^(Dockerfile$|\.dockerignore$|docker/|stream/|nginx/snippets/|analysis/|\.github/workflows/images\.yml$|\.github/scripts/base-images\.sh$)" "/tests/|\.md$"

# Whether a pull request also builds `slim-apple`, the one Apple Music twin that proves all three. The
# twins differ from their base variants only in the Chrome layer and the player's service, so what
# could break one is the Dockerfile and its ignore file, the image's rootfs (where the service and the
# run scripts that set it up live), the player itself, and the workflow. A narrower `variants`, which
# it implies, so a pull request that touches the sidecar or the audio chain does not pay for a browser.
flag apple "^(Dockerfile$|\.dockerignore$|docker/|stream/apple-player/|\.github/workflows/images\.yml$)" "/tests/|\.md$"
