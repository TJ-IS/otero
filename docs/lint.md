# Lint and formatting

Use Node.js 22.22 and the Go version in `server/go.mod`. Run `npm ci` and
`npm --prefix web-mui ci` from the repository root before checking the frontend.

## Commands

| Command                                     | What it does                                    |
| ------------------------------------------- | ----------------------------------------------- |
| `npm run lint`                              | Lint Node.js code, tests and repository scripts |
| `npm --prefix web-mui run lint`             | Lint the React Router frontend                  |
| `npm --prefix web-mui run check:ui`         | Check Liquid Glass imports and TypeScript types |
| `npm run format:check`                      | Report files that Prettier would change         |
| `(cd server && gofmt -l .)`                 | List Go files that need formatting              |
| `(cd server && go vet -mod=readonly ./...)` | Check Go packages for common mistakes           |

Do not run `npm run format` across the whole repository as part of an
unrelated change. Formatting should land in its own commit so review stays
focused.

## CI

The [CI workflow](../.github/workflows/ci.yml) fails on lint, formatting,
type-checking and Go vet errors. Prettier and ESLint skip the vendored
Liquid Glass sources so they stay comparable with the upstream release.
The frontend build still type-checks them. See the
[frontend guide](../web-mui/README.md#验证) for browser checks.
