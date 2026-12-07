package seed

import (
	"context"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
)

// bulkInsert writes rows with multi-row INSERTs. COPY would be faster, but
// PostgreSQL refuses COPY FROM into tables with row-level security for roles
// that do not bypass it, and the app role deliberately does not.
func bulkInsert(ctx context.Context, tx pgx.Tx, table string, cols []string, rows [][]any) (int64, error) {
	if len(rows) == 0 {
		return 0, nil
	}
	per := 60000 / len(cols) // stay below the 65535 parameter limit
	var total int64
	for start := 0; start < len(rows); start += per {
		end := min(start+per, len(rows))
		var b strings.Builder
		b.WriteString("INSERT INTO " + pgx.Identifier{table}.Sanitize() + " (" + strings.Join(cols, ", ") + ") VALUES ")
		args := make([]any, 0, (end-start)*len(cols))
		for i, row := range rows[start:end] {
			if i > 0 {
				b.WriteString(", ")
			}
			b.WriteByte('(')
			for j := range row {
				if j > 0 {
					b.WriteString(", ")
				}
				b.WriteString("$" + strconv.Itoa(len(args)+1))
				args = append(args, row[j])
			}
			b.WriteByte(')')
		}
		tag, err := tx.Exec(ctx, b.String(), args...)
		if err != nil {
			return total, err
		}
		total += tag.RowsAffected()
	}
	return total, nil
}
