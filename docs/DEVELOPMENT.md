# Development

[← Back to README](../README.md)

```bash
npm test
npm run lint
npm run build
npm run privacy-scan
npm run capture-fixtures
```

- `npm test` builds first, then runs Vitest.
- `npm run capture-fixtures` recaptures `tests/fixtures/mcp/` from prism-mcp against the sample stacks only.
- [sample-brief.md](sample-brief.md): full sample brief output
- [CHANGELOG.md](../CHANGELOG.md): release notes

An optional local-model summary was designed but not built; the brief is fully deterministic.
