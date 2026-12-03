# Contributing

1. Open an issue describing the behavior or change.
2. Keep Android SDK interactions behind the Electron main-process IPC boundary.
3. Avoid shell command strings; use `spawn(executable, args)`.
4. Add Node test coverage for parsing, path resolution, and input validation.
5. Run `npm test` and `npm run build` before submitting a pull request.
6. Do not submit BlueStacks proprietary code, extracted assets, keys, or copyrighted binaries.
