#!/bin/sh
# The GitHub Release for a version AMO has approved, with the XPI Mozilla signed for the listing:
#
#   WEB_EXT_API_KEY=... WEB_EXT_API_SECRET=... tools/release.sh 1.9.1 [--dry-run]
#
# It asks the AMO v5 API for the listed version, and stops with its status unless the file is
# public: an unreviewed, rejected or unlisted file never becomes a release. A public file is
# downloaded to web-ext-artifacts/tab-mixer-<version>.xpi and checked against AMO's hash, then
# `gh release create v<version>` attaches it and store/promo-video.mp4, with the notes from
# tools/release-notes.mjs. The tag v<version> has to be on GitHub already (--verify-tag), so the
# release can't land on whatever trunk is at the time. --dry-run does all of it except the
# release, and prints the gh command and notes instead.
#
# The API key and secret come from https://addons.mozilla.org/developers/addon/api/key/ and stay
# in the environment: the JWT goes to curl on stdin, never on a command line. AMO_API points the
# script at another server, which is how it was tested without a public version.
#
# AMO's queue (checked 2026-12-23 for TABMX-22): a new listed version can be uploaded while an
# earlier one is still awaiting review. The add-on keeps its place in the queue, the queue entry
# moves to the newest version, and the older unreviewed one is disabled, so it never goes public.
# Extension Workshop doesn't document this; the source is a Mozilla add-ons team member:
# https://discourse.mozilla.org/t/does-submitting-a-new-version-reset-your-position-in-the-review-queue/141597
# So once 1.9.1 is uploaded, 1.9.0 will never be public and only `release.sh 1.9.1` can succeed.
set -eu
cd "$(dirname "$0")/.."

version=${1:-}
dry_run=false
[ "${2:-}" = --dry-run ] && dry_run=true
if [ -z "$version" ] || { [ $# -gt 1 ] && ! $dry_run; } || [ $# -gt 2 ]; then
	echo 'usage: tools/release.sh <version> [--dry-run]' >&2
	exit 2
fi
if [ -z "${WEB_EXT_API_KEY:-}" ] || [ -z "${WEB_EXT_API_SECRET:-}" ]; then
	echo 'WEB_EXT_API_KEY and WEB_EXT_API_SECRET must be set (AMO API credentials)' >&2
	exit 2
fi

api=${AMO_API:-https://addons.mozilla.org/api/v5}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# Exits 1 with its own message when CHANGELOG.md has no notes for the version
node tools/release-notes.mjs "$version" > "$tmp/notes.md"

# One field of a JSON file, '' when it's missing
json () {
	node -p "const d = JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8')); ($2) ?? ''" "$1"
}

guid=$(json manifest.json 'd.browser_specific_settings.gecko.id')
# Named rather than taken from the remotes: upstream is SoundFixer's
repo=$(json manifest.json "d.homepage_url.replace('https://github.com/', '')")

# AMO takes a JWT signed with the secret, valid for at most five minutes: https://mozilla.github.io/addons-server/topics/api/auth.html
auth_header () {
	node -e "
		const crypto = require('crypto')
		const part = obj => Buffer.from(JSON.stringify(obj)).toString('base64url')
		const now = Math.floor(Date.now() / 1000)
		const head = part({ alg: 'HS256', typ: 'JWT' }) + '.' + part({ iss: process.env.WEB_EXT_API_KEY, jti: crypto.randomUUID(), iat: now, exp: now + 60 })
		const sig = crypto.createHmac('sha256', process.env.WEB_EXT_API_SECRET).update(head).digest('base64url')
		console.log('Authorization: JWT ' + head + '.' + sig)"
}

# The v prefix makes AMO look the version up by number rather than by id
code=$(auth_header | curl -sS --max-time 30 -H @- -o "$tmp/version.json" -w '%{http_code}' \
	"$api/addons/addon/$guid/versions/v$version/")
if [ "$code" != 200 ]; then
	detail=$(json "$tmp/version.json" 'd.detail' 2>/dev/null || true)
	detail=${detail%.}
	echo "AMO answered $code for $guid $version: ${detail:-no detail}. Nothing released." >&2
	exit 1
fi

channel=$(json "$tmp/version.json" 'd.channel')
status=$(json "$tmp/version.json" 'd.file?.status')
url=$(json "$tmp/version.json" 'd.file?.url')
hash=$(json "$tmp/version.json" 'd.file?.hash')
echo "AMO: $version is $channel, file status $status"
if [ "$channel" != listed ] || [ "$status" != public ]; then
	echo "Only a public listed file is released; $version's is ${status:-missing} ($channel). Nothing released." >&2
	exit 1
fi

# A public file needs no credentials, so the JWT doesn't follow the download to its CDN
xpi=web-ext-artifacts/tab-mixer-$version.xpi
mkdir -p web-ext-artifacts
curl -sSfL --max-time 120 -o "$tmp/signed.xpi" "$url"
sum=$(shasum -a 256 "$tmp/signed.xpi" | cut -d' ' -f1)
if [ "$hash" != "sha256:$sum" ]; then
	echo "The download doesn't match AMO's hash ($hash, got sha256:$sum). Nothing released." >&2
	exit 1
fi
mv "$tmp/signed.xpi" "$xpi"
echo "Signed XPI: $xpi"

set -- gh release create "v$version" "$xpi" store/promo-video.mp4 -R "$repo" \
	--verify-tag --title "Tab Mixer $version" --notes-file "$tmp/notes.md"
if $dry_run; then
	if ! gh api "repos/$repo/git/ref/tags/v$version" > /dev/null 2>&1; then
		echo "$repo has no tag v$version yet; push it before the real run." >&2
	fi
	if gh release view "v$version" -R "$repo" > /dev/null 2>&1; then
		echo "$repo already has a release v$version; the real run would fail." >&2
	fi
	echo "Dry run, would run: $*"
	echo '--- notes ---'
	cat "$tmp/notes.md"
	exit 0
fi
"$@"
