# Performance & Resilience

The original `Scale 120 restaurants` gate remains unchanged when the performance profile is not set. The separate Performance & Resilience workflow uses the existing disposable PostgreSQL runner, two loopback API processes, 120 tenants and sockets, real HTTP create/read requests, and no payment providers or production credentials.

| Profile | Soak | Stress |
| --- | --- | --- |
| PR smoke | 3 x 20 s at 30 req/s after warmup | 30, 60, 120, 240 req/s, 12 s per stage |
| Weekly/manual extended | 6 x 5 min at 30 req/s after warmup | Same rates, 30 s per stage |

Both profiles perform recovery at 30 req/s. Stress stops at the first target breach, 429, generator lag/backlog limit, or ceiling. No breach at the ceiling is reported as a lower bound, not saturation. A stress-stage breach is diagnostic, not automatically a failed workflow; baseline, soak, memory, recovery and data integrity assertions are blocking. A 429 or generator limit is not attributed to service saturation.

The fixture-only global rate ceiling is raised to 1,000,000 because the single loopback generator shares one IP; production settings and the original baseline are unchanged. Requests use fresh synthetic idempotency keys. Integrity checks compare durable orders with attempted keys and tenant IDs, reconcile HTTP successes, verify stock and Socket.IO delivery, and fail on cross-tenant data or disconnects. Duplicate events are counted for diagnostics because transport delivery may be at least once.

Event loop delay is collected using Node's monitorEventLoopDelay in each child API, not the generator. Report per-stage p95/p99/max, utilization, CPU cumulative microseconds, RSS, heap, external and array buffer bytes. Gate API event-loop p99 at 250 ms in required stages. Sample heap after two explicit GCs at quiescent checkpoints; detect persistent growth above max(64 MiB, 50% of warmed heap). This conservative heuristic catches large sustained regressions, not all memory leaks; RSS and other memory fields are diagnostic. No GC is forced during measured load. Thresholds are initial synthetic-runner budgets and require calibration.

Local invocation, from the backend with Node 22 and Docker:
```sh
npm ci
TENANT_E2E_PERFORMANCE_PROFILE=smoke npm run test:scale
TENANT_E2E_PERFORMANCE_PROFILE=extended npm run test:scale
```

Use disposable databases only. Do not supply real credentials or target production. Artifacts include runtime-performance.json and the original baseline report. The weekly schedule becomes active once merged into the default branch; the PR runs smoke and extended can be selected manually after the workflow is available on the default branch. A repository administrator can make Performance Resilience Validation a required check. No production sizing, external gateway, print hardware, or all-endpoint performance guarantee is implied.
