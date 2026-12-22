# @huriro/cli

`huriro` — the client CLI for humans and coding agents. It is a pure HTTP client for Huriro workspaces (device-flow login, workspace API keys, generated registry commands) and is separate from the server operator CLI shipped in `apps/server`.

## Install

Download the archive matching your OS and CPU architecture from [GitHub Releases](https://github.com/jeandedieuH/huriro/releases):

| Platform | Architecture          | Archive                                | Binary       |
| -------- | --------------------- | -------------------------------------- | ------------ |
| Linux    | x64                   | `huriro-cli-<tag>-linux-x64.tar.gz`    | `huriro`     |
| Linux    | arm64                 | `huriro-cli-<tag>-linux-arm64.tar.gz`  | `huriro`     |
| macOS    | arm64 (Apple Silicon) | `huriro-cli-<tag>-darwin-arm64.tar.gz` | `huriro`     |
| macOS    | x64 (Intel)           | `huriro-cli-<tag>-darwin-x64.tar.gz`   | `huriro`     |
| Windows  | x64                   | `huriro-cli-<tag>-windows-x64.zip`     | `huriro.exe` |

The release binaries are self-contained (no Node.js or Bun runtime required). Extract the archive, move `huriro` (or `huriro.exe`) into a directory on your `PATH`, and verify your installation with `huriro --help`.

macOS/Linux example:

```bash
tar -xzf huriro-cli-<tag>-linux-x64.tar.gz
sudo install -m 0755 huriro /usr/local/bin/huriro
```

Windows PowerShell example:

```powershell
Expand-Archive huriro-cli-<tag>-windows-x64.zip -DestinationPath "$env:LOCALAPPDATA\Programs\huriro"
$env:Path += ";$env:LOCALAPPDATA\Programs\huriro"
huriro --help
```

## Verify

Every release publishes `SHA256SUMS.txt`, CycloneDX and SPDX SBOMs, and GitHub build-provenance attestations for the CLI archives, compose bundle, and SBOMs.

```bash
sha256sum -c SHA256SUMS.txt
gh attestation verify huriro-cli-<tag>-linux-x64.tar.gz --repo jeandedieuH/huriro
```

On macOS use `shasum -a 256 -c SHA256SUMS.txt`; on Windows compare against `SHA256SUMS.txt` with `Get-FileHash -Algorithm SHA256`.

## Authenticate and first commands

```bash
huriro login --url https://huriro.example.com --write
huriro workspace use my-workspace
huriro queue
```

Use `--profile <name>` to isolate credentials and selected workspaces (default profile when omitted). For CI, set `HURIRO_URL`, `HURIRO_WORKSPACE`, and `HURIRO_API_KEY` (REST-audience workspace key; never accepted on `/mcp`).

## Output and automation

- `--json` emits the full tool result envelope; failures print `{ "error": { "code", "message", "exitCode" } }` on stderr with secrets redacted.
- `--fields a,b.c` projects structured output fields.
- `--jq .data[].title` selects values with a small jq-style path subset (property, index, `[]`).
- `--all` follows cursor pagination (up to 50 pages) and merges list results.
- `huriro completion bash|zsh|fish|powershell` prints a shell completion script.
- Exit codes: `0` ok, `2` usage, `3` auth, `4` approval_required, `5` rate-limited, `6` not-found.
