# genclidoc

Generate versioned CLI reference pages from the ORAS Cobra command tree (replaces help-scraping for new doc refreshes; see [issue #722](https://github.com/oras-project/oras-www/issues/722)).

## Run

From the repository root (requires the repo [`go.work`](../../go.work)):

```bash
go run ./tools/genclidoc -out /tmp/oras-cli-docs
```

From this directory:

```bash
go run . -out /tmp/oras-cli-docs
```

## Test

```bash
go test ./...
```

## Verify in Docusaurus

See [spotcheck/README.md](spotcheck/README.md) and PNGs in [spotcheck/](spotcheck/) for the #722 render check. Briefly: temporarily copy generated `.mdx` into `versioned_docs/version-1.4/commands/`, run `npx docusaurus build`, then restore those files from git.

Compare basenames with the committed set:

```bash
go run ./tools/genclidoc -out /tmp/oras-cli-docs
ls /tmp/oras-cli-docs | sort
ls versioned_docs/version-1.4/commands/*.mdx | xargs -n1 basename | sort
```