# Publishing to npm

Step-by-step guide to publish `react-chunk-uploader` (or any future version) to the public npm registry.

---

## One-time setup

### 1. Create an npm account

Go to https://www.npmjs.com/signup and create an account. Verify your email — npm will not let you publish until your email is verified.

### 2. Pick a package name that's free

The current name in `package.json` is `react-chunk-uploader`. Check whether it's still available:

```bash
npm view react-chunk-uploader
```

- If you get `npm error 404` → the name is free, you can publish.
- If you get a JSON response → the name is taken. Rename it in `package.json`. Two safe options:
  - **Scoped name (recommended for showcase):** `@yourusername/react-chunk-uploader`. Scoped packages can never collide.
  - **Plain name:** pick another, e.g. `react-resumable-uploader`, `react-chunkster`, `use-chunk-upload`.

If you go scoped, also confirm `publishConfig.access` is `"public"` (already set in this repo) — otherwise npm assumes private and rejects free accounts.

### 3. Update package.json fields

Edit these before your first publish:

```json
{
  "name": "@yourusername/react-chunk-uploader",
  "author": "Your Name <you@example.com>",
  "repository": { "type": "git", "url": "git+https://github.com/yourusername/react-chunk-uploader.git" },
  "bugs": { "url": "https://github.com/yourusername/react-chunk-uploader/issues" },
  "homepage": "https://github.com/yourusername/react-chunk-uploader#readme"
}
```

Also update the `Copyright (c) 2026 YOUR_NAME` line in `LICENSE`.

### 4. Push the repo to GitHub

```bash
cd /Users/pulkit.agrawal01/react-chunk-uploader
git init
git add .
git commit -m "Initial commit: react-chunk-uploader"
gh repo create react-chunk-uploader --public --source=. --push
# (or do it manually: create on github.com, then git remote add origin … && git push -u origin main)
```

---

## Build & test locally

```bash
npm install
npm test
npm run typecheck
npm run build
```

`npm run build` produces `dist/` with ESM, CJS, and `.d.ts` files. Inspect it with:

```bash
ls dist/
npm pack --dry-run
```

`npm pack --dry-run` shows exactly which files will end up in the published tarball. Confirm only `dist/`, `README.md`, `LICENSE`, and `package.json` are listed — no `src/`, no tests, no configs.

---

## Publish

### 1. Log in

```bash
npm login
```

A browser will open. Authenticate. Then verify:

```bash
npm whoami
```

### 2. Enable 2FA (strongly recommended)

```bash
npm profile enable-2fa auth-and-writes
```

This requires a TOTP code on every publish. Worth the friction — npm token leaks are common and 2FA blocks them.

### 3. First publish

```bash
npm publish
```

That runs `prepublishOnly` (build + tests) automatically, then uploads. If you used a scoped name, you're done. If unscoped, also done.

You should now see your package at:

```
https://www.npmjs.com/package/<your-package-name>
```

### 4. Try installing it from a fresh project

```bash
mkdir /tmp/try-uploader && cd /tmp/try-uploader
npm init -y
npm install <your-package-name>
node -e "console.log(Object.keys(require('<your-package-name>')))"
```

You should see `Uploader`, `useUpload`, etc.

---

## Publishing future versions

Use `npm version` — never edit the version field by hand. It bumps `package.json` and creates a git tag in one go.

```bash
npm version patch   # 0.1.0 -> 0.1.1   (bug fix)
npm version minor   # 0.1.0 -> 0.2.0   (new feature, backwards compatible)
npm version major   # 0.1.0 -> 1.0.0   (breaking change)
git push --follow-tags
npm publish
```

Follow [semver.org](https://semver.org). Once you're at 1.0.0, take breaking changes seriously.

### Pre-release versions

```bash
npm version prerelease --preid=beta   # 0.1.0 -> 0.1.1-beta.0
npm publish --tag beta
```

Users opt in with `npm install <pkg>@beta`. The default `latest` tag is untouched.

---

## Common gotchas

- **`403 You do not have permission to publish`** — name is taken. Rename or scope it.
- **`402 Payment Required`** on a scoped package — add `"publishConfig": { "access": "public" }` (already set here).
- **`E401 Unauthorized`** — your token expired. Run `npm login` again.
- **Files missing from the tarball** — check `files` in `package.json` and `.npmignore`. Run `npm pack --dry-run` before every publish.
- **Cannot unpublish after 72 hours** — npm only allows unpublishing within 72h of publishing, and only if no other package depends on it. Be careful with your first publish; consider a `0.0.1` smoke test if you're unsure.
- **Wrong README on npm** — the README on npm is whatever was in your repo at `npm publish` time. Republish a new patch version to update it.

---

## To showcase this work

A few things hiring managers actually look at:

1. **A link to the npm page** — `https://www.npmjs.com/package/<name>`. The download counter starts ticking the moment you publish.
2. **A link to the GitHub repo** with a clean README, examples folder, and green CI badge.
3. **A short "Why I built this" section** in the repo README — what gap, what design decisions, what tradeoffs. This is what separates a senior submission from a tutorial submission.
4. **A live demo** — deploy `examples/react-app.tsx` on Vercel/Netlify (free) with the example server on Render/Fly.io (free tier). 5 minutes of work, huge credibility boost.

Good luck shipping.
