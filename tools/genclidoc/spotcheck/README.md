# Docusaurus spot-check (#722)

Local verification that `genclidoc` output for oras **v1.4.0** renders on the docs site (format may differ from scraped pages; URLs/file names must match).

## Steps run

```bash
go run ./tools/genclidoc -out /tmp/oras-cli-docs
cp /tmp/oras-cli-docs/*.mdx versioned_docs/version-1.4/commands/   # temporary; restore from git after
npx docusaurus build
npx docusaurus serve
```

- **Build:** succeeded (`onBrokenLinks: warn` for `./oras_blob`, `./oras_manifest`, etc.—parent grouping slugs with no page; same as today with `docusaurus.config.js` `onBrokenLinks: "warn"`).
- **Pages checked:** `/docs/commands/use_oras_cli`, `/docs/commands/oras_push`, `/docs/commands/oras_completion_bash`

## Screenshots (attach to PR)

| File | Page |
|------|------|
| `use_oras_cli.png` | Root CLI / SEE ALSO links |
| `oras_push.png` | Command with Synopsis + examples |
| `oras_completion_bash.png` | Completion subcommand |

Do not commit generated MDX under `versioned_docs/` until #723.