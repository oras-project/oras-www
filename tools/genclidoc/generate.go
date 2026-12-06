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

	for i, cmd := range cmds {
		if err := writeCommand(cmd, outDir, i*10); err != nil {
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

func writeCommand(cmd *cobra.Command, outDir string, position int) error {
	var buf bytes.Buffer
	if err := doc.GenMarkdownCustom(cmd, &buf, rewriteLink); err != nil {
		return fmt.Errorf("markdown for %s: %w", cmd.CommandPath(), err)
	}
	body := escapeMDX(buf.String())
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

// escapeMDX escapes MDX-hostile characters outside fenced code blocks.
// Fence state is tracked per line. Inline code on a prose line is escaped too;
// the scanner does not treat backticks as a scope. Tab-indented lines outside
// fences (as in Cobra completion help) are wrapped in a fence with the tab
// stripped so MDX renders them as code and shell metacharacters stay unescaped.
func escapeMDX(s string) string {
	lines := strings.Split(s, "\n")
	var out []string
	inFence, inIndent := false, false
	for _, line := range lines {
		if inIndent && !strings.HasPrefix(line, "\t") {
			out = append(out, "```")
			inIndent = false
		}
		switch {
		case isFence(line):
			inFence = !inFence
			out = append(out, line)
		case inFence:
			out = append(out, line)
		case strings.HasPrefix(line, "\t"):
			if !inIndent {
				out = append(out, "```")
				inIndent = true
			}
			out = append(out, strings.TrimPrefix(line, "\t"))
		default:
			out = append(out, mdxEscaper.Replace(line))
		}
	}
	if inIndent {
		out = append(out, "```")
	}
	return strings.Join(out, "\n")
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
