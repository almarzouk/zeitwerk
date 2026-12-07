package handler

import (
	"context"
	"time"
)

type contextT = context.Context

// timeNow is replaceable in tests.
var timeNow = time.Now
