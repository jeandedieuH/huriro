# Security Policy

Huriro is built with multi-tenant PostgreSQL Row-Level Security (RLS), cryptographic session isolation, and supply-chain verification gates as core invariants. We welcome responsible vulnerability reports from researchers, operators, and contributors.

## Supported Versions

| Version | Supported |
| :------ | :-------- |
| `1.0.x` | Yes       |
| `< 1.0` | No        |

## Reporting a Vulnerability

**Please do not open a public GitHub issue for security vulnerabilities.**

Use one of these private channels:

1. **GitHub Private Vulnerability Reporting** *(preferred)*: Submit a report via the **Security → Advisories → Report a vulnerability** flow on [`jeandedieuH/huriro`](https://github.com/jeandedieuH/huriro/security/advisories/new).
2. **Email**: Send details to **security@huriro.xyz**.

### What to Include

- Affected component, version/commit SHA, and deployment mode (`self-host` or `cloud`)
- Clear reproduction steps or a minimal proof-of-concept
- Potential impact (for example, cross-tenant read/write, auth bypass, XSS/SSRF, secret exposure)
- Any suggested remediation, if known

## Response Targets

- **Acknowledgement**: Within **48 hours**
- **Triage & severity classification**: Within **5 business days**
- **Remediation & coordinated disclosure**: We aim to ship fixes and publish an advisory before public disclosure, crediting reporters who wish to be acknowledged.

## Security Architecture & Runbooks

- [Security Whitepaper](docs/security/whitepaper.md)
- [Threat Models (`M0`–`M6`)](docs/security/)
- [Pentest Readiness](docs/security/pentest-readiness.md)
- [Incident Response Runbook](docs/runbooks/incident-response.md)
- [Secret Rotation Runbook](docs/runbooks/rotate-secrets.md)
