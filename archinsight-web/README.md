# Archinsight Web

SvelteKit web editor for Insight architecture models.

The web app owns hosted repository state, authentication, HTTP APIs, Monaco
integration, browser rendering, and the editor workspace UI. It embeds
`@insight/language` for parsing, linking, diagnostics, queries, completion data,
flow sequence projection, and Graphviz DOT generation.

## Run Locally

```shell
npm --prefix archinsight-web install
npm --prefix archinsight-web run dev
```

Vite serves the app on port `5173` by default.

## Configuration

Runtime configuration comes from environment variables. Start from:

```text
archinsight-web/env.example
```

Common local settings:

- `ARCHINSIGHT_REPOSITORY_BACKEND=postgres` enables the Postgres repository backend.
- `ARCHINSIGHT_DATABASE_URL=postgres://...` configures the database connection.
- `ARCHINSIGHT_DATABASE_MIGRATIONS_ENABLED=true` runs built-in migrations.
- `ARCHINSIGHT_RUNTIME_PROFILE=all|editor|playground` restricts the HTTP surface
  exposed by a deployment. Use `all` only for local development.
- `ARCHINSIGHT_AUTH_TOKEN_SECRET=...` configures the persistent session-signing
  secret and is required in production, Postgres, and OIDC modes.
- `ARCHINSIGHT_AUTH_DEV_LOGIN_ENABLED=true` enables the development login route
  outside production. Production startup fails if this setting is enabled.
- `ARCHINSIGHT_AUTH_TOKEN_TTL_MINUTES=1440` controls standalone session lifetime;
  the default is 24 hours.
- `ARCHINSIGHT_AUTH_OIDC_*` configures OIDC providers.
- `ARCHINSIGHT_LIMITS_*` controls request size and render limits.
- `ARCHINSIGHT_RENDERER_ENABLED=false` keeps the optional backend renderer off.
  In this mode the backend neither executes Graphviz nor calls an external renderer.
  Browser Graphviz remains the primary path and is sufficient for a one-container
  installation. When enabled, configure `ARCHINSIGHT_RENDERER_URL`, a shared
  `ARCHINSIGHT_RENDERER_TOKEN`, timeout, and response limits; the backend calls
  the isolated service only after browser rendering fails.

Standalone JWT authentication is the default. Authentication sessions are
mutually exclusive: deployments use the Archinsight JWT cookie unless Ghost
integration is explicitly enabled with `ARCHINSIGHT_AUTH_GHOST_ENABLED=true`.

The server also accepts legacy `local/application.yaml` files through
`src/lib/server/config/local-config.ts`. Keep local files out of git.

## HTTP API

API routes live under `src/routes/api/`:

- `auth/` - current user, logout, development login, OIDC, Ghost sync, standalone token sync.
- `projects/` - project listing, files, folders, tree, structure, symbols, link, and SVG rendering.
- `playground/` - anonymous read/link/render API for the single published project; it exposes no mutations.
- `admin/playground/publication/` - publication management restricted to `playground_admin`.
- `health/` - health check endpoint.

Core server adapters live under `src/lib/server/`:

- `auth/` - auth config, token handling, OIDC, Ghost, and user data.
- `database/` - Postgres config, migrations, and query wrapper.
- `repository/` - in-memory and Postgres repository file systems.
- `language/` - web API pipeline over `@insight/language`.
- `render/` - server-side SVG rendering adapter.
- `security/` - request size and query limits.
- `publication/` - publication persistence and the restricted playground read model.

## Editor and playground deployments

Production can run the same image twice against one database:

- editor: `ARCHINSIGHT_RUNTIME_PROFILE=editor`, authenticated application credentials;
- playground: `ARCHINSIGHT_RUNTIME_PROFILE=playground`, the restricted
  `archinsight_playground` database role from `database/playground-role.sql`.

Run migrations once with a separate database owner/migration job and disable
migrations in both application deployments. Create the playground LOGIN role and
grant database `CONNECT` through deployment secret management, then run
`database/playground-role.sql` as the database owner. The playground role can select only
`public.playground_current_repository` and `public.playground_current_file`; it has no access
to private repositories or user data.

`playground_admin` is additive and grants only `publication:manage`. Grant it to
an existing user by stable id:

```sql
insert into public.userdata_role (user_id, role, granted_by)
values ('<user-id>', 'playground_admin', '<user-id>')
on conflict (user_id, role) do nothing;
```

The editor shows the publication checkbox only for this capability. All
repository mutations remain owner-scoped. In playground, mutation controls are
visible but disabled; publication management is disabled and hidden. Both
states are derived from the typed action catalog in `src/lib/actions/` and are
enforced independently by the backend.

## Checks

```shell
npm --prefix archinsight-web run check
npm --prefix archinsight-web run test:server
npm --prefix archinsight-web run test:security
```

Server and security tests mock repository and database adapters. They do not
require a local Postgres instance or depend on its contents.

Gradle also exposes:

```shell
./gradlew :archinsight-web:npmBuild
./gradlew :archinsight-web:npmCheck
./gradlew :archinsight-web:dockerBuild
./gradlew :archinsight-web:dockerPush
```

`dockerBuild` creates
`lonelylockley/archinsight:editor-ui-<version>` using the version from
the single `gradle.ext.archinsightVersion` value in `settings.gradle`. The image
is built for the `/app` context root by default.
Use `-ParchinsightImageRepository=<repository>` or
`-ParchinsightContextRoot=<path>` to override those release settings.
`dockerPush` publishes a `linux/amd64` image by default; it requires registry
authentication and accepts another target through
`-ParchinsightDockerPlatforms=<platforms>`. The local `dockerBuild` task keeps
using the host architecture for development smoke tests.

## Boundaries

Keep language semantics in `packages/insight-language`. Web code may translate
language results into HTTP DTOs, Monaco markers, Svelte state, repository
overlays, or browser-rendered SVG, but it should not duplicate parser/linker
rules.

## License

Copyright 2021-2026 Alexey Zaytsev

Licensed under the Apache License, Version 2.0. See [LICENSE](../LICENSE).
