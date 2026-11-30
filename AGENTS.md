# AirTwin development conventions

- Only change AirTwin_Next for this rewrite; do not modify the original platform.
- Use the AirTwin / Spring / MyBatis architecture for new Java features.
- Java modules are airtwin-api, airtwin-framework, airtwin-identity and airtwin-common;
  packages start with com.airtwin. Keep identity HTTP contracts and existing database
  table names compatible. Preserve upstream authorship and LICENSE attribution.
- Controllers handle HTTP and authorization; services own business rules and transactions;
  Mapper interfaces and XML own SQL. Do not add JdbcTemplate, JPA, or SQL strings to business services.
- Keep SQL under resources/mapper/airtwin and interfaces in the corresponding mapper package.
- Bind parameters with #{...}; never interpolate caller-provided SQL using ${...}.
- Preserve owner/project isolation, immutable scene revisions, idempotency, leases,
  FOR UPDATE / SKIP LOCKED semantics, and transaction boundaries during refactors.
- Flyway bootstrap is an infrastructure exception: its pre-migration schema check may
  use JDBC before business services initialize. Do not replace Flyway with Mapper DDL.
- Preserve existing HTTP contracts and frontend scientific scales. Add regression
  checks for mapper bindings and dynamic SQL; run compilation before handoff.
- Frontend-specific conventions remain in frontend/AGENTS.md.
