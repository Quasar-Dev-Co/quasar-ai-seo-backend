#!/usr/bin/env bash
set -euo pipefail

# Apify Extension Installer for QuasarAISEO Audit
# Wraps everything in main() to prevent partial execution on network failure

main() {
    SETTINGS_FILE="${HOME}/.claude/settings.json"
    CONFIG_DIR="${HOME}/.config/quasaraiseo"

    echo "══════════════════════════════════════════════"
    echo "║   Apify Extension - Installer              ║"
    echo "║   For QuasarAISEO Audit by Team Quasara    ║"
    echo "══════════════════════════════════════════════"
    echo ""

    # Check for npx
    if ! command -v npx &>/dev/null; then
        echo "ERROR: npx (Node.js) is required but not found."
        echo "Install Node.js from https://nodejs.org/ and try again."
        exit 1
    fi

    # Create config directory
    mkdir -p "${CONFIG_DIR}"

    # Check for existing token
    TOKEN_FILE="${CONFIG_DIR}/apify-token"
    if [ -f "${TOKEN_FILE}" ]; then
        APIFY_TOKEN=$(cat "${TOKEN_FILE}")
        echo "Found existing Apify token."
    else
        echo "Enter your Apify API token (found at https://console.apify.com/account/integrations):"
        read -r APIFY_TOKEN
        if [ -z "${APIFY_TOKEN}" ]; then
            echo "ERROR: No token provided. Aborting."
            exit 1
        fi
        echo "${APIFY_TOKEN}" > "${TOKEN_FILE}"
        chmod 600 "${TOKEN_FILE}"
        echo "Token saved to ${TOKEN_FILE}"
    fi

    # Update settings.json
    if [ ! -f "${SETTINGS_FILE}" ]; then
        echo "{}" > "${SETTINGS_FILE}"
    fi

    # Check if apify is already configured
    if python3 -c "
import json, sys
with open('${SETTINGS_FILE}') as f:
    s = json.load(f)
sys.exit(0 if 'apify' in s.get('mcpServers', {}) else 1)
" 2>/dev/null; then
        echo "Apify MCP server already configured in settings.json"
    else
        python3 -c "
import json
with open('${SETTINGS_FILE}') as f:
    s = json.load(f)
if 'mcpServers' not in s:
    s['mcpServers'] = {}
s['mcpServers']['apify'] = {
    'command': 'npx',
    'args': ['-y', '@apify/actors-mcp-server@latest'],
    'env': {'APIFY_TOKEN': '${APIFY_TOKEN}'}
}
with open('${SETTINGS_FILE}', 'w') as f:
    json.dump(s, f, indent=2)
print('Apify MCP server added to settings.json')
"
    fi

    echo ""
    echo "══════════════════════════════════════════════"
    echo "║   Apify Extension Installed Successfully   ║"
    echo "══════════════════════════════════════════════"
    echo ""
    echo "Available commands:"
    echo "  /seo apify serp \"keyword\"     — Live Google SERP data"
    echo "  /seo apify maps \"business\"    — Google Maps data"
    echo "  /seo apify social \"brand\"     — Social media mentions"
    echo "  /seo apify amazon \"product\"   — Amazon product data"
    echo "  /seo apify scrape \"url\"       — Full page scraping"
    echo ""
    echo "Restart Claude Code for MCP changes to take effect."
}

main "$@"
