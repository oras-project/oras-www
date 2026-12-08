package main

import (
	"bytes"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/spf13/cobra"
	"github.com/spf13/cobra/doc"
)

// legacyIndexPage is the only non-runnable parent that already has a page in
// versioned_docs/version-1.4/commands (oras_manifest_index.mdx). The other
// grouping commands (blob, manifest, repo, completion) do not. Skipping them
// keeps the generated filenames identical to that directory.
const legacyIndexPage = "oras manifest index"

// generate writes one MDX file per included command in root's tree.
// main is responsible for constructing root (root.New()); tests pass synthetic trees.
func generate(root *cobra.Command, outDir string) error {
	if root == nil {
		return fmt.Errorf("nil command")
	}
	root.InitDefaultHelpCmd()
	root.InitDefaultCompletionCmd()
	disableAutoGen(root)

	if err := os.MkdirAll(outDir, 0o755); err != nil {
		return err
	}

	var cmds []*cobra.Command
	walk(root, func(cmd *cobra.Command) {
		cmds = append(cmds, cmd)
	})

	pages := map[string]bool{}
	for _, cmd := range cmds {
		pages[strings.TrimSuffix(fileName(cmd), ".mdx")] = true
	}
	for i, cmd := range cmds {
		if err := writeCommand(cmd, outDir, i*10, pages); err != nil {
			return err
		}
	}
	return nil
}

func walk(cmd *cobra.Command, visit func(*cobra.Command)) {
	if cmd.Hidden || cmd.Deprecated != "" {
		return
	}
	if shouldWrite(cmd) {
		visit(cmd)
	}
	for _, child := range cmd.Commands() {
		walk(child, visit)
	}
}

// shouldWrite reports whether cmd gets its own page.
// Hidden and deprecated commands are omitted. Help is included (it is runnable).
// Completion shells are included; the completion parent is a grouping command
// and is omitted. Non-runnable grouping commands are omitted except
// legacyIndexPage, whose URL already exists.
func shouldWrite(cmd *cobra.Command) bool {
	if cmd.Hidden || cmd.Deprecated != "" {
		return false
	}
	if !cmd.HasParent() {
		return true
	}
	if cmd.CommandPath() == legacyIndexPage {
		return true
	}
	if !cmd.Runnable() && hasExportableChild(cmd) {
		return false
	}
	return true
}

func hasExportableChild(cmd *cobra.Command) bool {
	for _, child := range cmd.Commands() {
		if child.Hidden || child.Deprecated != "" {
			continue
		}
		return true
	}
	return false
}

func disableAutoGen(cmd *cobra.Command) {
	cmd.DisableAutoGenTag = true
	for _, child := range cmd.Commands() {
		disableAutoGen(child)
	}
}

func writeCommand(cmd *cobra.Command, outDir string, position int, pages map[string]bool) error {
	var body string
	if cmd.HasParent() {
		var buf bytes.Buffer
		if err := doc.GenMarkdownCustom(cmd, &buf, rewriteLink); err != nil {
			return fmt.Errorf("markdown for %s: %w", cmd.CommandPath(), err)
		}
		body = escapeMDX(promoteHeadings(cleanSeeAlso(buf.String(), pages)))
	} else {
		body = rootPage(cmd)
	}
	if !strings.HasSuffix(body, "\n") {
		body += "\n"
	}
	content := fmt.Sprintf("---\ntitle: %s\nsidebar_position: %d\nwarning: Do NOT modify this generated file\n---\n\n%s",
		titleFor(cmd), position, body)
	name := fileName(cmd)
	path := filepath.Join(outDir, name)
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		return fmt.Errorf("write %s: %w", name, err)
	}
	return nil
}

func titleFor(cmd *cobra.Command) string {
	if !cmd.HasParent() {
		return "Use the ORAS command line"
	}
	return cmd.CommandPath()
}

func fileName(cmd *cobra.Command) string {
	if !cmd.HasParent() {
		return "use_oras_cli.mdx"
	}
	return strings.ReplaceAll(cmd.CommandPath(), " ", "_") + ".mdx"
}

// rewriteLink maps Cobra's "<command path>.md" links onto Docusaurus slugs.
// oras.md becomes ./use_oras_cli; every other oras_x.md becomes ./oras_x.
func rewriteLink(name string) string {
	base := strings.TrimSuffix(name, ".md")
	if base == "oras" {
		return "./use_oras_cli"
	}
	return "./" + base
}

// rootPage is the landing page of the reference. The root command has no help
// text, so instead of Cobra's markdown it shows the output of `oras help`, which
// also lists the grouping commands that have no page of their own.
func rootPage(root *cobra.Command) string {
	// Cobra adds --help only when a command runs; `oras help` lists it.
	root.InitDefaultHelpFlag()
	return "# Use the ORAS command line\n\n" +
		"To list available commands, either run `oras` with no parameters or execute `oras help`:\n\n" +
		"```\n" + root.UsageString() + "```\n\n"
}

// cleanSeeAlso removes SEE ALSO entries that link to a command without a
// page, such as the grouping command oras blob, and the SEE ALSO heading when
// no entry is left. It also drops the dash Cobra writes after a link to a
// command with no short description, such as the root. pages holds the
// written page names without ".mdx".
func cleanSeeAlso(md string, pages map[string]bool) string {
	var out []string
	for _, line := range strings.Split(md, "\n") {
		if rest, ok := strings.CutPrefix(line, "* ["); ok {
			if _, link, ok := strings.Cut(rest, "](./"); ok {
				target, _, _ := strings.Cut(link, ")")
				if !pages[target] {
					continue
				}
				line = strings.TrimSuffix(line, "\t - ")
			}
		}
		out = append(out, line)
	}
	md = strings.Join(out, "\n")
	if heading := strings.LastIndex(md, "### SEE ALSO"); heading >= 0 && !strings.Contains(md[heading:], "* [") {
		md = strings.TrimRight(md[:heading], "\n") + "\n"
	}
	return md
}

// promoteHeadings raises Cobra's headings by one level outside fences, so a
// page starts with an H1 for the command, which Docusaurus then shows as the
// page title only once, and its sections are H2.
func promoteHeadings(md string) string {
	lines := strings.Split(md, "\n")
	inFence := false
	for i, line := range lines {
		if isFence(line) {
			inFence = !inFence
		} else if !inFence && strings.HasPrefix(line, "##") {
			lines[i] = line[1:]
		}
	}
	return strings.Join(lines, "\n")
}

// escapeMDX escapes MDX-hostile characters outside fenced code blocks.
// Fence state is tracked per line. Inline code on a prose line is escaped too;
// the scanner does not treat backticks as a scope. Lines indented with a tab
// (as in Cobra completion help) or two spaces (as in the example commands of
// ORAS help) outside fences are wrapped in a fence with that indent stripped,
// so MDX renders them as code and shell metacharacters stay unescaped.
func escapeMDX(s string) string {
	lines := strings.Split(s, "\n")
	var out []string
	inFence, inIndent := false, false
	for _, line := range lines {
		rest, indented := cutIndent(line)
		if inIndent && !indented {
			out = append(out, "```")
			inIndent = false
		}
		switch {
		case isFence(line):
			inFence = !inFence
			out = append(out, line)
		case inFence:
			out = append(out, line)
		case indented:
			if !inIndent {
				out = append(out, "```")
				inIndent = true
			}
			out = append(out, rest)
		default:
			out = append(out, mdxEscaper.Replace(line))
		}
	}
	if inIndent {
		out = append(out, "```")
	}
	return strings.Join(out, "\n")
}

// cutIndent strips one level of indent, a tab or two spaces, from line and
// reports whether there was one. A line of only whitespace is not indented.
func cutIndent(line string) (string, bool) {
	if strings.TrimSpace(line) == "" {
		return line, false
	}
	if rest, ok := strings.CutPrefix(line, "\t"); ok {
		return rest, true
	}
	return strings.CutPrefix(line, "  ")
}

func isFence(line string) bool {
	return strings.HasPrefix(strings.TrimSpace(line), "```")
}

var mdxEscaper = strings.NewReplacer(
	"<", `\<`,
	">", `\>`,
	"{", `\{`,
	"}", `\}`,
)
