# Changelog

Changes to the protocol (SPEC.md) and the `exia-package` tools. Protocol version stays `exia: 1` unless noted.

## 1.2.0 - Unreleased

### Added
- Protocol version 2 (`exia: 2`), for packages that use any of the following; everything in version 1 still works.
- `multi` fields: several options on at once, such as languages, given to the addon as a list or joined text.
- `shared` on fields and options: the debrid service, each service's key, languages and Hide CAM and TS are the
  person's own Exia settings, filled in from them, saved back, and asked once when several packages are set up
  together. Allowed in version 1 packages too.
- Addon `encoding`: `pipe` (Torrentio), `base64` (Comet) and `post` (MediaFusion) besides the SDK's.
- Lists, objects and `$when` in addon `config`.
- Install links with several `url`s, in the order to try them. After setup Exia opens Settings › Sources.
- Mihon repositories by their `index.pb` link: its reachable status is checked at that link.
- `render()` returns the request to make for `post` addons, and `finish()` makes it; `validate()` checks the new
  rules and says when a package needs `"exia": 2`.

## 1.1.0 - 2026-11-17

### Added
- `probe` on `repository` and `addon` items: a URL that answers now, so Exia shows reachable status and the
  icon before the person fills in templates. `validate` warns when a templated `url` has no `probe`.
- Clients may load packages over `http` from private network addresses while testing.
- Compatibility rules (SPEC.md section 9).
- `exia-package serve`: hosts your package on your Wi-Fi with a QR code that opens it in Exia, and checks it
  again on every save.
- `exia-package init`: writes a starter `exia.json`.
- `validate` gives the line and column of every problem, suggests the right word for typos, and marks lines in
  GitHub Actions. `--json` prints machine-readable results.
- A GitHub Action: `uses: tronschell/exia-protocol@v1`.
- Published to npm as `exia-package`.

## 1.0.0 - 2026-11-17

### Added
- Exia Package Protocol version 1: repositories, addons, metadata, setup fields, templates, install links.
