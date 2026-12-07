# Feature Flags Inventory

All runtime feature flags live in [`nuxt.config.ts`](../nuxt.config.ts) under
`runtimeConfig.public` and default to enabled unless explicitly turned off via
environment variables.

## Metrics Policy

No automated flag-metrics or telemetry SDK is active (`metrics: none`). Changes
are evaluated via manual observation, `/health.json`, and visual/CI checks.

## Active Flags

| Flag                   | Env Override             | Owner     | Metric | Removal Condition                                                   |
| :--------------------- | :----------------------- | :-------- | :----- | :------------------------------------------------------------------ |
| `protectedCaseStudies` | `PROTECTED_CASE_STUDIES` | `bovas85` | `none` | Permanent config flag (comma-separated protected case study slugs). |

## Cleanup Protocol

When a temporary rollout flag meets its removal condition, file a
`chore(cleanup):` issue using [`.github/ISSUE_TEMPLATE/cleanup.yml`](../.github/ISSUE_TEMPLATE/cleanup.yml)
so scheduled maintenance can remove the flag and fallback branch.
