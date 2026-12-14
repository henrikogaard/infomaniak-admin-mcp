# Changelog

## 2.0.0

Security hardening with breaking defaults. See README "Breaking defaults" for
migration notes.

- API compatibility. Use account-scoped Public Cloud queries, dedicated kChat
  team authentication and bot pagination, and kDrive v3 cursor listings.
  Accept nullable file metadata and send the required time and metric filters
  for drive statistics.
- Packaging. The optional browser integration is excluded from the default
  install. The CI checks include an independent tarball installation, production
  audit and MCP startup on Node.js 22.9.0 and 24.

- Default to read-only. Mutating tools are hidden from `tools/list` and
  rejected at call time unless `INFOMANIAK_ALLOW_WRITES=true` (or
  `INFOMANIAK_READ_ONLY=false`). Optional allow and deny lists are enforced at
  call time, not only by hiding tools.
- `INFOMANIAK_AUTH_MODE` now defaults to `disabled`. Session-cookie auth is
  opt-in (`auto` or `manual`) and grants a full account session beyond the API
  token's scopes.
- HTTP transport requires `MCP_HTTP_TOKEN`, validates `Host` and `Origin`, and
  binds to loopback unless `MCP_HTTP_ALLOW_REMOTE=true`.
- Public API paths are normalized. Dot-segments, encoded variants, and
  manager-private `/proxy` routes are rejected. Write methods on the generic
  API tool are denied unless writes are enabled.
- Optional `INFOMANIAK_HUMAN_APPROVAL` requires an operator
  `infomaniak-admin-mcp approve <handle>` before a planned write can apply.
- Audit log default path is `$HOME/.infomaniak-admin-mcp/audit.jsonl`. Mutating
  audit writes fail closed. `infomaniak_undo` follows the guarded, audited
  path and marks a history entry undone only after the reversal applied.
- Mailbox and FTP/SSH create tools accept `generate_password`, `password_env`,
  or `password_file` as alternatives to a password tool argument.
- Undo authorizes only the reversing handle in its own async context.
  The pending command shows the operation and selected target identifiers.
- Mailbox and FTP/SSH confirmation fingerprints bind the complete operation,
  including the password source without retaining the plaintext password.
- `password_env` accepts only names listed in `INFOMANIAK_PASSWORD_ENV_ALLOW`.
  `password_file` requires a regular file of at most 4096 bytes inside
  `INFOMANIAK_PASSWORD_FILE_DIR`. Symlink files are rejected.
- The generic public API tool accepts its documented `/api/v4/` namespace
  and encoded identifiers such as mailbox addresses. Public and Manager
  paths preserve literal percent signs encoded as `%25`.
- Upgraded the MCP SDK and Zod package to security-fixed releases; the server
  uses Zod's v3 compatibility entry point to preserve its existing schemas.
- Node.js 22.9.0 or newer is required. The production audit covers the default
  npm install. Separately installed optional peers need an independent audit.
