# genclidoc

Generates the CLI reference pages under `versioned_docs/version-*/commands/` from the ORAS Cobra command tree.

## Refresh the pages

From the repository root:

```bash
npm run refresh-commands          # every version in versions.json
./tools/genclidoc/refresh.sh 1.4  # only the versions given
```

For each version, `refresh.sh` looks up the exact release in `versions-map` (for example `1.4 1.4.0`), builds genclidoc in a fresh module against that `oras.land/oras` release, and replaces the version's `.mdx` pages. Each release is built with its own Cobra and pflag, so the pages match that release's `--help`. One module cannot hold two oras versions, so the `go.mod` in this directory is used only for development and tests. Go and network access to the Go module proxy are required. The `go` directive of each release fetches the Go toolchain it needs.

Commit the regenerated files. The site build does not regenerate them.

## Add a preview version

- Add the version with a `-preview` suffix to `versions.json` (for example `"1.4-preview"`, appended to the list) and to `versions-map` (for example `1.4-preview 1.4.0-beta.1`).
- Create `versioned_docs/version-1.4-preview/` with a `commands/` directory, and `versioned_sidebars/version-1.4-preview-sidebars.json`.
- Run `./tools/genclidoc/refresh.sh 1.4-preview` and commit the result.

Pages of a `-preview` version get the "unreleased" banner from `docusaurus.config.js`. Nothing else needs to change.

## Promote a preview version to GA

- In `versions.json`, remove the `-preview` suffix and move the version to the top.
- In `versions-map`, remove the `-preview` suffix and set the GA release.
- Rename `versioned_docs/version-1.4-preview` to `versioned_docs/version-1.4`, and `versioned_sidebars/version-1.4-preview-sidebars.json` to `versioned_sidebars/version-1.4-sidebars.json`.
- Run `./tools/genclidoc/refresh.sh 1.4` and commit the result.

## Test

```bash
cd tools/genclidoc && go test ./...
```

After a refresh, `npx docusaurus build` should report no broken links.
