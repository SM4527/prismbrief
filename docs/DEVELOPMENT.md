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
- [sample-brief.md](sample-brief.md): full sample brief output. After regenerating it (`UPDATE_SAMPLE=1 npx vitest run tests/sample-brief.test.ts`), run `node scripts/render-sample-brief.mjs` to redraw `sample-brief.png` (needs Chrome or Edge).
- [CHANGELOG.md](../CHANGELOG.md): release notes

An optional local-model summary was designed but not built; the brief is fully deterministic.
