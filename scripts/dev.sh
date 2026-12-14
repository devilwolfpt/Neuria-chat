#!/usr/bin/env bash
#
# Development script for llama-ui
#
# Starts the Storybook and Vite dev servers.
# Note: the backend (Ollama bridge or llama-server) must be started separately.
#
# Usage:
#   bash scripts/dev.sh
#   npm run dev

set -e
cd "$(dirname "$0")/.."

# Ensure node_modules are installed
if [ ! -d "node_modules" ]; then
    echo "Installing npm dependencies..."
    npm ci
fi

# Install git hooks if missing (only inside a git checkout)
if [ -d ".git" ] && { [ ! -f ".git/hooks/pre-commit" ] || [ ! -f ".git/hooks/pre-push" ]; }; then
    echo "Git hooks missing, installing them..."
    bash scripts/git-hooks/install.sh || echo "Failed to install git hooks, continuing anyway..."
fi

cleanup() {
    echo "Cleaning up..."
    kill 0 2>/dev/null || true
    exit
}
trap cleanup SIGINT SIGTERM

echo "Starting development servers..."
# --insecure-http-parser handles malformed HTTP responses from llama-server
# (some responses have both Content-Length and Transfer-Encoding headers)
npx storybook dev -p 6006 --ci &
NODE_OPTIONS="--insecure-http-parser" npx vite dev --host 0.0.0.0 &

wait
