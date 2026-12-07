package main

import (
	"embed"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path"
	"runtime"
	"strings"
	"syscall"
	"time"
)

//go:embed all:dist
var embeddedDist embed.FS

func openBrowser(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	case "darwin":
		cmd = exec.Command("open", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	_ = cmd.Start()
}

func listenLocal() (net.Listener, error) {
	for _, addr := range []string{"127.0.0.1:5173", "127.0.0.1:8080", "127.0.0.1:0"} {
		ln, err := net.Listen("tcp", addr)
		if err == nil {
			return ln, nil
		}
	}
	return nil, fmt.Errorf("failed to bind a local port")
}

func main() {
	distFS, err := fs.Sub(embeddedDist, "dist")
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error loading embedded assets: %v\n", err)
		os.Exit(1)
	}

	fileServer := http.FileServer(http.FS(distFS))
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		clean := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if clean == "" || clean == "." {
			clean = "index.html"
		}
		if _, err := fs.Stat(distFS, clean); err != nil {
			// Fallback to index.html for SPA routes
			r2 := r.Clone(r.Context())
			r2.URL.Path = "/"
			fileServer.ServeHTTP(w, r2)
			return
		}
		fileServer.ServeHTTP(w, r)
	})

	ln, err := listenLocal()
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error: %v\n", err)
		os.Exit(1)
	}

	url := fmt.Sprintf("http://%s", ln.Addr().String())
	srv := &http.Server{Handler: handler}

	fmt.Println("==========================================")
	fmt.Println("  JellyWrap Web (Portable Local Launcher)")
	fmt.Printf("  Running at: %s\n", url)
	fmt.Println("  Press Ctrl+C or close this window to exit.")
	fmt.Println("==========================================")

	go func() {
		time.Sleep(300 * time.Millisecond)
		openBrowser(url)
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	go func() {
		<-stop
		_ = srv.Close()
	}()

	if err := srv.Serve(ln); err != nil && err != http.ErrServerClosed {
		fmt.Fprintf(os.Stderr, "Server error: %v\n", err)
		os.Exit(1)
	}
}
