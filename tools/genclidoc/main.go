package main

import (
	"flag"
	"fmt"
	"os"

	"oras.land/oras/cmd/oras/root"
)

func main() {
	out := flag.String("out", "", "directory to write generated CLI reference files")
	flag.Parse()
	if *out == "" {
		fmt.Fprintln(os.Stderr, "genclidoc: -out is required")
		flag.Usage()
		os.Exit(2)
	}
	if err := generate(root.New(), *out); err != nil {
		fmt.Fprintf(os.Stderr, "genclidoc: %v\n", err)
		os.Exit(1)
	}
}
