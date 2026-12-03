# Security policy

Please report vulnerabilities privately to the repository owner rather than opening a public issue containing exploit details.

## Current security boundaries

- Renderer JavaScript cannot access Node.js directly.
- IPC is limited to explicit Android-device operations.
- Commands are spawned without a shell and use validated arguments.
- APK installation is user-initiated through a file picker.

This is an early development build, not a security-audited product. Use disposable virtual devices for untrusted APKs. Never run unknown applications against personal accounts or sensitive data.
