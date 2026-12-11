package httpapi

import (
	"net/http"
	"net/http/httputil"
	"net/url"
	"time"
)

// operationsProxy keeps legacy workflows available while they are moved to Go.
// The upstream URL comes from startup configuration, never from a request.
func operationsProxy(upstream *url.URL) http.Handler {
	proxy := &httputil.ReverseProxy{
		Rewrite: func(request *httputil.ProxyRequest) {
			request.SetURL(upstream)
			request.SetXForwarded()
			// The Go listener sits behind the frontend. Preserve the public origin
			// for signed PDF links and URLs shown in the operations application.
			for _, name := range []string{"X-Forwarded-Host", "X-Forwarded-Proto"} {
				if value := request.In.Header.Get(name); value != "" {
					request.Out.Header.Set(name, value)
				}
			}
		},
		ErrorHandler: func(w http.ResponseWriter, _ *http.Request, _ error) {
			writeJSON(w, http.StatusBadGateway, map[string]string{"error": "operations service unavailable"})
		},
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Imports, streamed answers and reconciliation may exceed the API's
		// ordinary response deadline. Keep the longer deadline on this proxy.
		_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(3 * time.Minute))
		proxy.ServeHTTP(w, r)
	})
}
