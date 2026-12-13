# Hosting, Edge Auth, and UI Verification Guardrails

## Hosting Target

The portfolio deploys solely to Cloudflare Workers via Alchemy using
`.github/workflows/deploy-cloudflare.yml` and `alchemy.run.ts`. Production runs
on `nunziellasalluce.com` with `www.nunziellasalluce.com` as an alias, and
pull requests receive ephemeral `*.nunziellasalluce.workers.dev` preview
deployments that clean up automatically when the PR closes. The repository
never deploys to Netlify, and Netlify configuration or targets do not belong in
workflows, runtime code, or documentation.

## Edge Authentication

Protected case study access runs at the Nitro and Cloudflare edge through
`server/utils/auth.ts` and `server/routes/api/verify-access.post.ts`. The
`CASE_STUDY_PASSWORD` secret lives in Cloudflare Workers bindings and GitHub
Secrets, never in WordPress ACF fields or committed repository files. Server
validation compares the submitted password and issues an HTTP-only SHA-256
cookie.

## Mandatory UI Visual Verification

Every pull request that modifies user-facing UI, styles, templates, or layouts
requires automated browser visual verification across both `1280x800` desktop
and `390x844` mobile viewports before commit or handoff. Each run inspects
rendered states, saves PNG screenshots and an H.264 `.mp4` walkthrough video
(`yuv420p`, `-movflags +faststart`) under `.github/assets/`, and links those
artifacts in the pull request description.

## References

- [ADR 0001: Visual Testing][adr-0001]
- [ADR 0003: Hosting and Auth][adr-0003]

[adr-0001]: ../docs/adr/0001-mandatory-ui-visual-testing-and-evidence.md
[adr-0003]: ../docs/adr/0003-hosting-auth-and-branch-boundaries.md
