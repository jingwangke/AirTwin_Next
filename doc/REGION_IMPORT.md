# Unified region import

The normal workflow is now: name + building GeoJSON (or existing uploaded asset) + base-station XLSX → preview → confirm and enter.

No empty scene is created during preview. Assets are uploaded first and retained if preview fails, allowing correction and retry. Unused assets can be removed through advanced file management. Scene creation still uses the existing transactional scene service. Replacing a selected region uses expectedVersion, preserving immutable historical inputs and rejecting concurrent edits.

## Current scope

- Automatic building preview supports standard WGS84 GeoJSON or explicit CRS84, Polygon/MultiPolygon, up to 10,000 features / 100,000 vertices, within existing 5 MB upload limits.
- Extent and local origin are computed from building coordinates with padding. Stations outside that extent are rejected; they are not silently clipped or moved.
- Height is a common numeric property, preferentially height_m / Height / height / HEIGHT. Users can specify another field and must confirm metre units and coordinates.
- Station preview uses the existing XLSX parser, shows warnings/default values and all parsed station/sector parameters. No additional empty scene is required.
- geometrySettings is persisted in each scene document. Python uses those defaults unless explicit job options override them. Old documents without this field retain their old behaviour.
- SHP ZIP / local-coordinate automatic preview is not implemented; these remain under advanced import. Full polygon topology validation remains in the compute validator, not this bounds preview.
- The current replacement action imports both datasets together; a separate graphical per-station editor is not included.

## Verification

- Java API Docker image built successfully.
- TypeScript check and Vite build passed; radio preflight: 19 checks.
- Python test_engine: 19 tests, including persisted geometry defaults.
- Integration smoke suite: 172 checks, including new draft station preview, building bounds/Height detection, missing-field rejection and cross-account isolation.
- Browser interaction/visual acceptance has not yet been performed for the new import form.

API and worker images were updated without recreating database or Redis containers. No original-platform files or database passwords were changed.
