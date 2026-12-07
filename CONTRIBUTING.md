# Contributing

These rules apply to everyone who changes this repository — people and AI agents alike.

## Branch workflow (mandatory)

**Every change is made on a branch and reaches `main` only through a pull request.** Nothing is
committed directly on `main` and nothing is pushed directly to `main` — no exceptions for "small"
changes, documentation, formatting or fixes.

1. Start from an up-to-date `main`:

   ```bash
   git switch main && git pull --ff-only
   git switch -c <type>/<short-description>
   ```

2. Commit on the branch, push it, and open a pull request against `main`.
3. CI must be green (`lint`, `typecheck`, `test`, `build`, migration check, secret scan, dependency audit) before merging.
4. After merging, delete the branch.

Never force-push to `main`, and never rewrite its history.

### Branch names

`<type>/<short-kebab-description>`, using the same types as commit messages:

| Type        | Use for                                  | Example                     |
| ----------- | ---------------------------------------- | --------------------------- |
| `feat/`     | new functionality                        | `feat/orders-create-order`  |
| `fix/`      | bug fixes                                | `fix/health-check-timeout`  |
| `refactor/` | behavior-preserving code changes         | `refactor/error-handler`    |
| `test/`     | tests only                               | `test/carriers-http-routes` |
| `docs/`     | documentation only                       | `docs/adr-003-auth`         |
| `chore/`    | tooling, dependencies, CI, configuration | `chore/upgrade-fastify`     |

One branch per coherent change. Do not mix unrelated work in the same branch.

### Commit messages

[Conventional Commits](https://www.conventionalcommits.org/): `<type>: <imperative summary>`, e.g.
`feat: add order creation use case`.

### Local guard

`pnpm install` configures git to use the versioned hooks in [`.githooks/`](.githooks/)
(`core.hooksPath`). They reject commits made while on `main` and pushes that target `main`. If you
cloned before this was introduced, run `pnpm install` once (or `git config core.hooksPath .githooks`).

Do not bypass the hooks with `--no-verify`. If a hook blocks you, you are on the wrong branch:
create one and continue there (`git switch -c <type>/<name>` carries uncommitted changes with it).

## AI agents

In addition to the rules above:

- Before the first file change of a task, check the current branch (`git branch --show-current`).
  If it is `main`, create a branch for the task first.
- Only commit, push or open pull requests when the user asks. Never merge a pull request unless the
  user explicitly asks for it.
- Starting an [autonomous execution run](docs/engineering/autonomous-execution-protocol.md) asks for
  commits, pushes and pull requests for its cards only.

## Before opening a pull request

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

Schema changes must include the generated migration (`pnpm db:generate`). See
[CLAUDE.md](CLAUDE.md) for the full working agreement and coding conventions.

## Secret scanning

CI runs [Gitleaks](https://github.com/gitleaks/gitleaks) (job **Secret scan**) on every pull request
and on pushes to `main`, always scanning the **full git history** of the checked-out ref with a pinned,
checksum-verified Gitleaks binary (bump the version and SHA-256 together in `ci.yml`). A detected secret
fails the job; findings are redacted in the log. Configuration
lives in [`.gitleaks.toml`](.gitleaks.toml): default rules stay on, and the only allowlist entry is the
documented local-development placeholder `postgres://tms:tms@localhost:5432/tms` in
`apps/api/.env.example` and the config test. Do not widen it with broad paths or patterns; add a new
entry only for a value that is provably not a secret, and justify it in the file.

Run it locally before pushing (install Gitleaks from its
[releases](https://github.com/gitleaks/gitleaks/releases)):

```bash
gitleaks git --redact --verbose .        # scan the full git history
gitleaks dir --redact --verbose .        # scan the working tree, including uncommitted files
```

If a scan reports a **real** secret:

1. Treat it as compromised, even if the commit was never merged: revoke or rotate it at the provider
   first. Removing it from git does not make it safe again.
2. Remove it from the code and load it through validated configuration (`shared/config/env.ts`).
3. If it reached a pushed branch or `main`, rewriting history is a separate, deliberate decision —
   ask the repository owner. Never force-push to `main`.
4. Record what was exposed and when it was rotated in the pull request.

If it is a false positive, prefer changing the code or fixture so it no longer looks like a secret. Use an
allowlist entry only as a last resort.

## Dependency vulnerability scanning

CI runs `pnpm audit --audit-level high` (job **Dependency audit**) on every pull request and on pushes
to `main`. It audits the committed `pnpm-lock.yaml` — direct and transitive dependencies, production and
development — without installing anything or changing versions or the lockfile.

**Policy**

- **High and critical** vulnerabilities fail the job. **Moderate and low** are not blocking; run
  `pnpm audit` locally to review them.
- Each finding names the vulnerable package, the patched versions and the dependency path. Fix it by
  upgrading the package (or the direct dependency that pulls it in), then commit the updated lockfile.
- If no fix exists or the vulnerable code path is not reachable, add the advisory to
  `pnpm.auditConfig.ignoreGhsas` in the root `package.json` in the same pull request, with the reason in
  the PR description. Never ignore an advisory without a written justification.
- Dependencies are never upgraded automatically by CI.

Because the audit queries a live advisory database, a pull request can fail on a newly published advisory
even if it did not touch dependencies. Treat that as a real finding and fix it in its own pull request.

## GitHub Actions pinning

Every `uses:` reference in `.github/workflows/` must point to a **full 40-character commit SHA**, never to
a tag or branch such as `@v4` — tags are mutable and can be moved to malicious code. Keep the release
version as a trailing comment so the pin stays readable:

```yaml
- uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0
```

To add or bump an action:

1. Pick a release tag and resolve it to its commit:
   `gh api repos/<owner>/<repo>/tags --paginate -q '.[] | select(.name=="<tag>") | .commit.sha'`.
2. Review the action at that commit (what it runs, what it can access) before pinning it.
3. Use the SHA in `uses:` and put the tag in the comment. Bump SHA and comment together.

Keep workflow `permissions` at the minimum required (currently `contents: read` at the top level) and
do not add actions that a shell step can replace — see how Gitleaks is installed directly in `ci.yml`.
