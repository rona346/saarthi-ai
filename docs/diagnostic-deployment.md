# Private diagnostic deployment

`frontend-v1` uses a private JSON artifact containing the exact deployed bank.
Provision it through private deployment storage and give only the application
server and authorized release operators read access. Mount it read-only in the
server runtime, outside public asset directories, and set the server process
variable `SAARTHI_FRONTEND_BANK_PATH` to its absolute path. Provision the mount on
each runtime instance. Deployments with a build or runtime packaging step must
explicitly provide the mount to the running server.

For Vercel deployments, use a private Vercel Blob store instead of a filesystem
mount. Set `SAARTHI_FRONTEND_BANK_BLOB_PATH` to the immutable object pathname.
The server retrieves it with the private Blob SDK; the pathname, Blob URL,
credentials and payload remain server-only. Use separate stores or immutable
environment-specific pathnames for Preview/Staging and Production. Vercel's
project-scoped OIDC authentication is preferred; do not add a client-visible
Blob URL or signed URL to an assessment response.

For local authorized runs, `.saarthi-private/` is an ignored staging directory.
Keep the production bank and parity suite in approved private storage. Exclude
them and server build artifacts from public source, build uploads and caches.
The environment variable holds a file path. The artifact itself must never be
placed in an environment template, public assets, CI logs or Git.

## Compatibility and failure behavior

The server loads the bank lazily when a diagnostic operation needs the rubric.
The artifact must keep the original ID, role, version, prompts, option and field
IDs, and scoring data. The existing fingerprint is checked against the applied
version record. The fingerprint includes JSON member order. Use the exact
approved artifact and avoid reserializing or editing it. The active diagnostic
cannot start, resume, submit or render its results with a missing, malformed or
mismatched bank. Existing data and migration files remain unchanged.

The attempt form receives prompts and options. Signed-in students can review
their own submitted responses and awarded and maximum points. The rubric,
accepted responses and rubric explanations remain server-side.

## Release checks

- Run `pnpm test` in a public checkout. It uses synthetic diagnostic fixtures
  with disposable databases and needs no private artifact.
- In authorized private CI, restore the original production parity suite and
  its Vitest config from private storage. Set `SAARTHI_FRONTEND_BANK_PATH` to the
  approved artifact and run `pnpm exec vitest run --config .saarthi-private/vitest.config.mts`
  when using the local staging directory layout. This suite uses disposable
  databases and checks the deployment bank against migration metadata.
- For public release, review the staged files and scan the browser output for
  production rubric markers. Keep server assets and their source maps private.
