package handler

import (
	"encoding/json"
	"net/http"
	"reflect"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/almarzouk/zeitwerk/api/internal/httpx"
	"github.com/almarzouk/zeitwerk/api/internal/types"
)

// Version is the API version shown in the OpenAPI document (set at build time).
var Version = "1.0.0"

// OpenAPI builds the OpenAPI 3.1 document from the route table, so the
// documentation can never drift from the router.
func (h *Handler) OpenAPI(version string) map[string]any {
	g := &specGen{schemas: map[string]any{}, names: map[reflect.Type]string{}, taken: map[string]reflect.Type{}}
	paths := map[string]map[string]any{}
	for _, rt := range h.Routes() {
		path := "/api/v1" + rt.Path
		if paths[path] == nil {
			paths[path] = map[string]any{}
		}
		paths[path][strings.ToLower(rt.Method)] = g.operation(rt)
	}
	paths["/api/v1/team/live/stream"] = map[string]any{"get": map[string]any{
		"tags": []string{"Team"}, "summary": "Anwesenheit live (Server-Sent Events)", "operationId": "getTeamLiveStream",
		"x-roles":   []string{"team_lead", "hr"},
		"responses": map[string]any{"200": map[string]any{"description": "Ereignisstrom", "content": map[string]any{"text/event-stream": map[string]any{"schema": map[string]any{"type": "string"}}}}},
	}}
	paths["/api/health"] = map[string]any{"get": map[string]any{
		"tags": []string{"System"}, "summary": "Systemzustand", "operationId": "getHealth", "security": []any{},
		"responses": map[string]any{"200": map[string]any{"description": "OK"}, "503": map[string]any{"description": "Datenbank nicht erreichbar"}},
	}}
	g.schemas["Problem"] = g.structSchema(reflect.TypeOf(httpx.Problem{}))

	tags := map[string]bool{}
	for _, rt := range h.Routes() {
		tags[rt.Tag] = true
	}
	tagList := []map[string]string{}
	for t := range tags {
		tagList = append(tagList, map[string]string{"name": t})
	}
	sort.Slice(tagList, func(i, j int) bool { return tagList[i]["name"] < tagList[j]["name"] })

	return map[string]any{
		"openapi": "3.1.0",
		"info": map[string]any{
			"title":   "ZeitWerk API",
			"version": version,
			"description": "Arbeitszeiterfassung und Schichtplanung. Fehler folgen RFC 9457 (application/problem+json). " +
				"Schreibende Anfragen brauchen den Header X-ZeitWerk-Client und dürfen einen Idempotency-Key mitsenden. " +
				"Rollen: employee (Mitarbeiter), team_lead (Teamleitung), hr (Personal), admin, payroll (Lohnbüro).",
		},
		"servers": []map[string]string{{"url": "/"}},
		"tags":    tagList,
		"paths":   paths,
		"security": []any{
			map[string]any{"cookieAuth": []string{}},
			map[string]any{"bearerAuth": []string{}},
		},
		"components": map[string]any{
			"schemas": g.schemas,
			"securitySchemes": map[string]any{
				"cookieAuth":   map[string]any{"type": "apiKey", "in": "cookie", "name": "zw_access"},
				"bearerAuth":   map[string]any{"type": "http", "scheme": "bearer", "bearerFormat": "JWT"},
				"terminalAuth": map[string]any{"type": "apiKey", "in": "header", "name": "Authorization", "description": "Terminal zwt_…"},
			},
		},
	}
}

// ServeOpenAPI serves the document as JSON.
func (h *Handler) ServeOpenAPI(version string) http.HandlerFunc {
	doc, _ := json.Marshal(h.OpenAPI(version))
	return func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "public, max-age=300")
		_, _ = w.Write(doc)
	}
}

type specGen struct {
	schemas map[string]any
	names   map[reflect.Type]string
	taken   map[string]reflect.Type
}

var pathParam = regexp.MustCompile(`\{(\w+)\}`)

func (g *specGen) operation(rt Route) map[string]any {
	op := map[string]any{
		"tags":        []string{rt.Tag},
		"summary":     rt.Summary,
		"operationId": operationID(rt),
	}
	var params []any
	for _, m := range pathParam.FindAllStringSubmatch(rt.Path, -1) {
		schema := map[string]any{"type": "string"}
		if strings.HasSuffix(m[1], "id") || strings.HasSuffix(m[1], "Id") {
			schema["format"] = "uuid"
		}
		params = append(params, map[string]any{"name": m[1], "in": "path", "required": true, "schema": schema})
	}
	for _, q := range rt.Query {
		params = append(params, map[string]any{"name": q.Name, "in": "query", "schema": queryType(q.Type)})
	}
	write := isWrite(rt.Method)
	if write {
		params = append(params, map[string]any{"name": CSRFHeader, "in": "header", "required": true,
			"description": "Client-Kennung (web, mobile, terminal); Schutz gegen CSRF.", "schema": map[string]any{"type": "string"}})
		if rt.Auth == AuthUser {
			params = append(params, map[string]any{"name": IdempotencyHeader, "in": "header",
				"description": "Wiederholte Anfragen mit gleichem Schlüssel liefern 24 h lang die erste Antwort.",
				"schema":      map[string]any{"type": "string", "maxLength": 128}})
		}
	}
	if len(params) > 0 {
		op["parameters"] = params
	}
	if rt.In != nil {
		op["requestBody"] = map[string]any{"required": true, "content": map[string]any{"application/json": map[string]any{"schema": g.schema(rt.In)}}}
	}
	switch rt.Auth {
	case AuthPublic:
		op["security"] = []any{}
	case AuthTerminal:
		op["security"] = []any{map[string]any{"terminalAuth": []string{}}}
	}
	if len(rt.Roles) > 0 {
		op["x-roles"] = rt.Roles
		op["description"] = "Rollen: " + strings.Join(rt.Roles, ", ")
	}
	if write && rt.Auth == AuthUser {
		op["x-demo-allowed"] = rt.DemoOK
	}

	status := rt.Status
	if status == 0 {
		status = http.StatusOK
	}
	ok := map[string]any{"description": http.StatusText(status)}
	switch {
	case rt.Raw != "":
		ok["content"] = map[string]any{rt.Raw: map[string]any{"schema": map[string]any{"type": "string"}}}
	case rt.Out != nil && status != http.StatusNoContent:
		ok["content"] = map[string]any{"application/json": map[string]any{"schema": g.schema(rt.Out)}}
	}
	problem := map[string]any{"application/problem+json": map[string]any{"schema": map[string]any{"$ref": "#/components/schemas/Problem"}}}
	responses := map[string]any{itoa(status): ok, "default": map[string]any{"description": "Fehler (RFC 9457)", "content": problem}}
	if rt.Auth != AuthPublic {
		responses["401"] = map[string]any{"description": "Nicht angemeldet", "content": problem}
		responses["403"] = map[string]any{"description": "Keine Berechtigung oder Demo schreibgeschützt", "content": problem}
	}
	if rt.In != nil {
		responses["422"] = map[string]any{"description": "Validierungsfehler", "content": problem}
	}
	op["responses"] = responses
	return op
}

func itoa(n int) string {
	b, _ := json.Marshal(n)
	return string(b)
}

func operationID(rt Route) string {
	var b strings.Builder
	b.WriteString(strings.ToLower(rt.Method))
	for _, part := range strings.FieldsFunc(rt.Path, func(r rune) bool { return r == '/' || r == '-' }) {
		if strings.HasPrefix(part, "{") {
			part = "by" + strings.ToUpper(part[1:2]) + part[2:len(part)-1]
		}
		b.WriteString(strings.ToUpper(part[:1]) + part[1:])
	}
	return b.String()
}

func queryType(t string) map[string]any {
	switch t {
	case "integer", "boolean":
		return map[string]any{"type": t}
	case "uuid", "date":
		return map[string]any{"type": "string", "format": t}
	}
	return map[string]any{"type": "string"}
}

var (
	tUUID     = reflect.TypeOf(uuid.UUID{})
	tNullUUID = reflect.TypeOf(uuid.NullUUID{})
	tTime     = reflect.TypeOf(time.Time{})
	tDate     = reflect.TypeOf(types.Date{})
	tClock    = reflect.TypeOf(types.Clock{})
	tInt2     = reflect.TypeOf(pgtype.Int2{})
	tRaw      = reflect.TypeOf(json.RawMessage{})
)

func nullable(s map[string]any) map[string]any {
	if ref, ok := s["$ref"]; ok {
		return map[string]any{"anyOf": []any{map[string]any{"$ref": ref}, map[string]any{"type": "null"}}}
	}
	if t, ok := s["type"].(string); ok {
		s["type"] = []string{t, "null"}
		return s
	}
	return s
}

func (g *specGen) schema(t reflect.Type) map[string]any {
	switch t {
	case tUUID:
		return map[string]any{"type": "string", "format": "uuid"}
	case tNullUUID:
		return map[string]any{"type": []string{"string", "null"}, "format": "uuid"}
	case tTime:
		return map[string]any{"type": "string", "format": "date-time"}
	case tDate:
		return map[string]any{"type": "string", "format": "date"}
	case tClock:
		return map[string]any{"type": "string", "pattern": "^\\d{2}:\\d{2}$"}
	case tInt2:
		return map[string]any{"type": []string{"integer", "null"}}
	case tRaw:
		return map[string]any{}
	}
	switch t.Kind() {
	case reflect.Pointer:
		return nullable(g.schema(t.Elem()))
	case reflect.String:
		return map[string]any{"type": "string"}
	case reflect.Bool:
		return map[string]any{"type": "boolean"}
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64:
		return map[string]any{"type": "integer"}
	case reflect.Float32, reflect.Float64:
		return map[string]any{"type": "number"}
	case reflect.Slice, reflect.Array:
		if t.Elem().Kind() == reflect.Uint8 {
			return map[string]any{"type": "string", "contentEncoding": "base64"}
		}
		return map[string]any{"type": "array", "items": g.schema(t.Elem())}
	case reflect.Map:
		return map[string]any{"type": "object", "additionalProperties": g.schema(t.Elem())}
	case reflect.Struct:
		if t.Name() == "" {
			return g.structSchema(t)
		}
		return map[string]any{"$ref": "#/components/schemas/" + g.name(t)}
	}
	return map[string]any{}
}

// name registers a named struct once and returns its component name.
func (g *specGen) name(t reflect.Type) string {
	if n, ok := g.names[t]; ok {
		return n
	}
	n := t.Name()
	if base, arg, ok := strings.Cut(n, "["); ok {
		// generic instance such as List[pkg.ListEmployeesRow] -> ListEmployeesRowList
		arg = strings.TrimSuffix(arg[strings.LastIndex(arg, ".")+1:], "]")
		n = arg + base
	}
	if other, ok := g.taken[n]; ok && other != t {
		pkg := t.PkgPath()[strings.LastIndex(t.PkgPath(), "/")+1:]
		n = strings.ToUpper(pkg[:1]) + pkg[1:] + n
	}
	g.names[t], g.taken[n] = n, t
	g.schemas[n] = map[string]any{} // placeholder for recursion
	g.schemas[n] = g.structSchema(t)
	return n
}

func (g *specGen) structSchema(t reflect.Type) map[string]any {
	props := map[string]any{}
	required := []string{}
	g.fields(t, props, &required)
	s := map[string]any{"type": "object", "properties": props}
	if len(required) > 0 {
		sort.Strings(required)
		s["required"] = required
	}
	return s
}

func (g *specGen) fields(t reflect.Type, props map[string]any, required *[]string) {
	for i := 0; i < t.NumField(); i++ {
		f := t.Field(i)
		tag := f.Tag.Get("json")
		if tag == "-" {
			continue
		}
		name, opts, _ := strings.Cut(tag, ",")
		if f.Anonymous && name == "" {
			ft := f.Type
			if ft.Kind() == reflect.Pointer {
				ft = ft.Elem()
			}
			if ft.Kind() == reflect.Struct {
				g.fields(ft, props, required)
				continue
			}
		}
		if !f.IsExported() {
			continue
		}
		if name == "" {
			name = f.Name
		}
		props[name] = g.schema(f.Type)
		if !strings.Contains(opts, "omitempty") && !strings.Contains(opts, "omitzero") {
			*required = append(*required, name)
		}
	}
}
