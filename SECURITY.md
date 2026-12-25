# Security Policy

## Security Model

MapinBox is designed around local-only ownership and minimal attack surface:

- **No Apple authorization bypass**: All iPhone location simulation requires official iOS Developer Mode and explicit on-device user confirmation.
- **Local-only credential storage**: iPhone pairing records, Wi-Fi credentials, and map API keys are stored only on your own computer (with `0600` permissions) or in your ESP32 board's local NVS partition. Public firmware images never contain API keys or credentials.
- **Control plane isolation**: Sensitive HTTP endpoints verify the receiving local interface (Bluetooth PAN or AP subnet) and enforce `Host` / `Origin` checks to prevent cross-site or upstream-LAN tampering.
- **Physical confirmation for full backups**: Exporting a `.mapinboxbackup` (which includes pairing records and credentials) requires physically holding the board's `BOOT` button within a short authorization window bound to a single client IP.

## Reporting a Vulnerability

If you discover a security vulnerability (for example, unauthorized control access from upstream Wi-Fi, CSRF bypass, secret leakage in logs/diagnostics, or serial provisioning flaws):

1. **Do not** open a public issue with exploit details.
2. Report it privately via **GitHub Security Advisories** (`Security` → `Report a vulnerability`) or contact the repository maintainer directly.
3. Include affected firmware version / commit, board model, reproduction steps, and potential impact.
