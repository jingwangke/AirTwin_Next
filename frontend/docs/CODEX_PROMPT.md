# Codex Task Prompt — AirTwin 仿真控制台

> 把下面的内容直接发给 Codex。让它先读仓库里的两份文档，再按 Phase 实施。

---

You are implementing the AirTwin low-altitude digital-twin frontend in this repository.

## 0. Read first

Read these files completely before editing:

- `README.md`
- `docs/FRONTEND_SPEC.md`
- `docs/PAGE_ACTIONS.md`
- `src/pages/SimulationConsolePage.tsx`
- `src/components/`
- `src/store/consoleStore.ts`
- `src/api/client.ts`
- `src/types.ts`
- `src/styles.css`

## 1. Product context

AirTwin is not a marketing 3D dashboard. It is an engineering console for low-altitude communication simulation:

1. User configures a campus scene, base stations, and UAV missions.
2. Backend runs coverage / SINR simulation asynchronously.
3. Frontend shows run progress, coverage table, link details, events, logs.
4. User can compare runs, apply AI suggestions, download artifacts, and replay results.

The current page is the **simulation workbench** (`/projects/:projectId/simulations/:runId`).

## 2. Hard constraints

- Keep the current visual language: light tool shell, deep teal accent, low-saturation GIS map, thin borders, 4–6px radius, no neon / glow / dark sci-fi dashboard.
- Keep the layout: 52px top bar, 44px workflow bar, 260px sidebar, 1fr center (57% map / 43% results), 372px inspector, 28px status bar.
- Keep the top workflow as a **stepper**, not a button group. Do not make users think “仿真” is the run button.
- The actual run actions are:
  - top-right `.btn-run-top` “运行仿真”
  - inspector `.btn.primary` “运行新仿真”
  - results `.btn-cancel` “取消运行”
- Use existing React components and CSS classes. Do not introduce Tailwind, MUI, Ant Design, or a second design system.
- Use TypeScript strict mode. No `any` unless justified.
- Use TanStack Query for server state and Zustand for UI state.
- Keep `/src/api/client.ts` as an adapter. Real API calls must be behind the adapter, not scattered in components.
- Do not add Cesium directly to components. Implement a `CesiumMapAdapter` and keep `MapPanel` / `SceneMap` interfaces stable.
- Desktop-first: 1800×1120 is the design baseline; 1440×900 must not break. Mobile is out of scope.
- All interactive elements must be real `<button>` / `<a>` / form controls with `aria-label` when icon-only.
- No fake success. If an API is not ready, show an explicit “待接入” toast / disabled state, not a fake result.

## 3. Current implemented scope

- Topbar, workflow stepper, sidebar tree, run queue, map panel, result tabs, inspector tabs.
- Run / cancel / save / AI apply mutations against mock adapter.
- Modals: run, cancel, history, compare, AI, evidence, command palette.
- Coverage table, link table, event list, log console, CSV export.
- Map layer toggles and UAV selection.
- Smoke test script: `scripts/smoke.mjs` (requires a running preview + Edge remote debugging).

Do not rewrite what already works. Extend it.

## 4. Phase plan

### Phase 1 — API contract and real data

1. Replace the mock functions in `src/api/client.ts` with a typed API client.
2. Generate types from the backend OpenAPI if available; otherwise define request/response types in `src/api/types.ts` and map them into `src/types.ts`.
3. Keep a `USE_MOCK=true` fallback controlled by `VITE_USE_MOCK`.
4. Implement:
   - `GET /api/v1/projects/:projectId/simulations/:runId`
   - `GET /api/v1/projects/:projectId/runs?cursor=`
   - `POST /api/v1/projects/:projectId/simulations`
   - `POST /api/v1/runs/:runId/cancel`
   - `POST /api/v1/projects/:projectId/configs`
   - `GET /api/v1/runs/:runId/coverage`
   - `GET /api/v1/runs/:runId/links`
   - `GET /api/v1/runs/:runId/events`
   - `GET /api/v1/runs/:runId/logs`
   - `GET /api/v1/runs/:runId/compare?baseline=`
   - `GET /api/v1/ai/suggestions/:id/evidence`
   - `POST /api/v1/ai/suggestions/:id/apply`
   - `GET /api/v1/runs/:runId/artifacts/:artifactId/download`
5. Add loading / empty / error states for the whole page and each tab.
6. On mutation success, update the TanStack Query cache. Do not full-page reload.

### Phase 2 — Real map adapter

1. Add CesiumJS.
2. Create `src/components/map/CesiumMapAdapter.ts` implementing:

```ts
export interface MapAdapter {
  mount(element: HTMLElement): Promise<void>
  destroy(): void
  setLayers(layers: Record<LayerKey, boolean>): void
  flyToUav(uavId: string): void
  fitCampus(): void
  onSelectUav(cb: (id: string) => void): () => void
}
```

3. Keep `MapPanel` as the shell: layer chips, 3D/2D switch, legend, scale, UAV popover.
4. Render:
   - 3D Tiles for campus buildings.
   - Coverage as COG/PMTiles imagery layer with opacity.
   - Base stations and UAVs as `PointPrimitiveCollection` / `BillboardCollection`.
   - Route as `PolylineCollection`.
   - NFZ as polygon with red outline / hatch or translucent fill.
5. Add 2D mode using Cesium `SceneMode.SCENE2D` or a MapLibre fallback.
6. Implement fit / locate / measure / compass; remove the “待接入” toasts.
7. Do not create one React component per building; use Cesium primitives.

### Phase 3 — Additional pages

Implement these routes with the same shell, but different main content:

- `/projects/:projectId/scenes`
- `/projects/:projectId/base-stations`
- `/projects/:projectId/missions`
- `/projects/:projectId/results/:runId`
- `/projects/:projectId/settings`

Wire the workflow stepper:

- Steps 1–3 become clickable when the corresponding page exists.
- Step 5 becomes enabled when the run is succeeded.
- The current step is derived from the URL, not from Zustand.

Use the button/API mapping in `docs/PAGE_ACTIONS.md` §8.

### Phase 4 — Realtime and tables

1. Add SSE for run progress:

```text
GET /api/v1/runs/:runId/events
event: progress
data: { phase, progress, message }
```

2. Add WebSocket for telemetry:

```text
WS /api/v1/ws/telemetry?runId=...
```

3. Implement reconnect with exponential backoff.
4. Keep run state in Query cache as the source of truth; use SSE events only to update specific fields.
5. Add TanStack Table for:
   - coverage table sorting / filtering
   - link table
   - run history pagination
6. Add exported CSV for the active tab and download of artifacts.

### Phase 5 — Quality

1. Add Vitest + Testing Library.
2. Add tests for:
   - run modal open / confirm
   - cancel modal
   - layer toggles
   - result tab switching
   - inspector tab switching
   - command palette
3. Add Playwright E2E for the main path:
   - load workbench
   - run simulation
   - switch tabs
   - open compare
   - open AI evidence
4. Add `eslint` + `prettier`.
5. Add ErrorBoundary and Sentry hook.
6. Ensure no unresolved console errors.

## 5. Interaction rules

- `运行仿真` / `运行新仿真`: open confirm modal, then `POST /simulations`, then set run status to `queued`.
- `取消运行`: only enabled when status is `running` or `queued`; open confirm modal; then `POST /runs/:id/cancel`.
- `保存配置`: `POST /configs`; show saved timestamp toast.
- AI `查看依据`: open evidence modal; no mutation.
- AI `应用并重跑`: show diff and impact, require explicit confirmation, then `POST /ai/suggestions/:id/apply`; never silently modify current run.
- Layer chips: local UI state only; `aria-pressed`.
- Tabs: local UI state; do not refetch on every tab switch if data already cached.
- Export CSV: current tab data only; include UTF-8 BOM for Excel.
- All modals: close on Esc, X, and backdrop click; focus returns to trigger button.
- All async buttons: disable while pending and show progress text.

## 6. Visual rules

- Page background `#F3F6F8`, panel `#FFFFFF`, border `#DDE4E8`.
- Accent `#0F6B78`; success `#15803D`; warning `#B45309`; danger `#B91C1C`; AI `#6D5BD0`.
- Map: light GIS style, not dark sci-fi. Buildings `#BBCAD1` / `#9FB2BA`, campus `#D5E5DA`, coverage teal/amber/blue at low opacity.
- Table header `#F8FAFB`; row height 31px; font 9–10px.
- No gradients except coverage, AI suggestion strip, and subtle modal shadow.
- Keep the AI accent limited to the suggestion strip, AI tab, and AI modals.
- Do not add large KPI cards or circular progress rings.

## 7. Definition of done

- `pnpm typecheck` passes.
- `pnpm build` passes.
- `pnpm dev` loads `/projects/wushan/simulations/R-0248`.
- No horizontal scroll at 1440×900 and 1800×1120.
- All actions in `docs/PAGE_ACTIONS.md` have either a real implementation or an explicit disabled / “待接入” state.
- The top workflow is visually a process indicator; only filled buttons trigger execution.
- The main path works end-to-end against the real backend or mock adapter.
- README updated with API base URL, env vars, and run instructions.

## 8. Start

```bash
pnpm install
pnpm typecheck
pnpm dev
```

Then implement Phase 1 first. Do not start with Cesium or new pages before the API adapter and error/loading/empty states are solid.
