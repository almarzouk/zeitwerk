// Command openapi writes the OpenAPI document generated from the route table.
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"os"

	"github.com/almarzouk/zeitwerk/api/internal/config"
	"github.com/almarzouk/zeitwerk/api/internal/handler"
	"github.com/almarzouk/zeitwerk/api/internal/service"
)

func main() {
	out := flag.String("o", "", "output file (default stdout)")
	flag.Parse()
	h := handler.New(&service.Service{}, config.Config{})
	doc, err := json.MarshalIndent(h.OpenAPI(handler.Version), "", "  ")
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	doc = append(doc, '\n')
	if *out == "" {
		_, _ = os.Stdout.Write(doc)
		return
	}
	//nolint:gosec // G306: the API description is public
	if err := os.WriteFile(*out, doc, 0o644); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
