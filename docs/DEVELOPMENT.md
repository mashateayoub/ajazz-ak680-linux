# Development

| path | what |
|---|---|
| `web/` | ajazz-config, the web app (Svelte 5, SvelteKit, Tailwind 4, WebHID) |
| `web/src/lib/ajazz/` | the keyboard's protocol: packets, dongle and cable links, device |
| `driver/` | Python replacement for the official app's Windows driver |
| `tools/` | extract the layout and device table from the AJAZZ installer; pack a release |
| `docs/PROTOCOL.md` | the protocol, and how it was recovered |

## Run it

Needs Node.js 20.19+ or 22.12+. `./install-web.sh` once generates
`web/src/lib/ajazz/devices/ak680max.json`, the keyboard's layout. It comes from
AJAZZ's files, so git ignores it; never commit it.

```sh
cd web
npm ci
npm run dev        # http://localhost:5173, without a keyboard: /demo
```

## Tests

```sh
python3 -m unittest discover -s tests -v
(cd web && npm run check && npm run lint && npm test)
```

They need neither a keyboard nor AJAZZ's files.

## Release

1. Set the version in `web/package.json` (`npm version --no-git-tag-version 1.2.0`
   in `web/`) and merge it.
2. Push the tag `v1.2.0`.

[`release.yml`](../.github/workflows/release.yml) then tests and builds the web
app, packs it with [`package_release.sh`](../tools/package_release.sh) and
attaches it to a GitHub release, together with its SHA-256 hash and
`install-web.sh`.

By hand, from a clean clone of the tag (the script refuses a build that has
AJAZZ's layout in it):

```sh
(cd web && npm ci)
tools/package_release.sh dist
gh release create v1.2.0 --verify-tag --generate-notes dist/* install-web.sh
```
