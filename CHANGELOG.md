# Changelog

## 2.0.0

Security hardening with breaking defaults. See README "Breaking defaults" for
migration notes.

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
