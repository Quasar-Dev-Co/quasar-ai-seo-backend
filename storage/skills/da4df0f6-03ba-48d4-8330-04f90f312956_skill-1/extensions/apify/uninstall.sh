#!/usr/bin/env bash
set -euo pipefail

# Apify Extension Uninstaller for QuasarAISEO Audit

main() {
    SETTINGS_FILE="${HOME}/.claude/settings.json"
    TOKEN_FILE="${HOME}/.config/quasaraiseo/apify-token"

    echo "Removing Apify MCP extension..."

    # Remove from settings.json
    if [ -f "${SETTINGS_FILE}" ]; then
        python3 -c "
import json
with open('${SETTINGS_FILE}') as f:
    s = json.load(f)
if 'mcpServers' in s and 'apify' in s['mcpServers']:
    del s['mcpServers']['apify']
    with open('${SETTINGS_FILE}', 'w') as f:
        json.dump(s, f, indent=2)
    print('Removed apify from settings.json')
else:
    print('Apify not found in settings.json')
" 2>/dev/null || true
    fi

    # Remove token
    if [ -f "${TOKEN_FILE}" ]; then
        rm -f "${TOKEN_FILE}"
        echo "Removed Apify token file"
    fi

    echo "Apify extension uninstalled."
}

main "$@"
