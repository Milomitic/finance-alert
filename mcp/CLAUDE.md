# Server MCP locale, in sola lettura — regole operative

Si carica quando leggi un file sotto `mcp/`. Storia:
docs/lezioni/infrastruttura.md § «Server MCP locale».

- Gira sul PC dell'utente (stdio) e legge l'API di produzione con un token; Claude Code
  lo trova da `.mcp.json`. Dettagli e strumenti in `mcp/README.md`. Test:
  `cd mcp && uv run pytest`, con ambiente e lockfile propri, fuori da quelli del backend.
- **Sola lettura per costruzione, sul server**: `api/deps._utente_da_token` accetta
  `Authorization: Bearer` solo su GET/HEAD e risponde 403 al resto, anche col token
  giusto. Non allargarlo. In produzione c'è solo l'impronta (`MCP_TOKEN_SHA256` nel
  Secret, `optional` nello StatefulSet); il token in chiaro sta in
  `~/.finance-alert/mcp-token` sul PC e non si stampa mai. Revoca: togliere la chiave dal
  Secret e riavviare il pod.
- `mcp` 2.x ha rinominato `FastMCP` in `MCPServer` (`mcp.server.mcpserver`), e i campi di
  `ToolAnnotations` sono snake_case (`read_only_hint`), con l'alias camelCase solo in
  rete: il test sugli strumenti verifica entrambi.
- Se ogni chiamata scade, è l'allowlist della 443 (`infra/CLAUDE.md`).
- Domande statistiche sul passato («quante volte il Nasdaq...», «come si è comportato X
  dopo...»): strumento `storico`, poi il calcolo in Python sul file in cui il client salva
  la risposta (titoli ~10 anni dal database; mercati — indici, oro, petrolio, crypto —
  con la storia completa). Fuori da una sessione MCP lo stesso codice si chiama da
  `cd mcp && uv run python` con `finance_alert_mcp.leggi_storico(...)`. Fissa le
  definizioni (quale media, che cos'è un evento, contro quale base) e dille nella
  risposta: è lì che un conteggio cambia di molto.
