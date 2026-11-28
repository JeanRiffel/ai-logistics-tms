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
3. CI must be green (`lint`, `typecheck`, `test`, `build`, migration check) before merging.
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

## Before opening a pull request

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

Schema changes must include the generated migration (`pnpm db:generate`). See
[CLAUDE.md](CLAUDE.md) for the full working agreement and coding conventions.
