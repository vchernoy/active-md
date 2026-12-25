# Releasing

The normal release is in the [README](../README.md#releasing). This page is about a package that is new on npm.

## First version of a new package

npm lets the `release` workflow publish a package only after the package exists and names the workflow as its trusted
publisher. So the maintainer publishes the first version by hand. Until then `scripts/publish-release.mjs` lists the
package under `BY_HAND`: a release publishes the others as usual and ends with a warning that names this one.

Now under `BY_HAND`: `packages/cli` (`@vchernoy/activemd`).

1. **Release the other packages first**, with the normal workflow. The new package depends on exactly that version of
   them. The workflow has then already checked the new package's tarball too. In the pull request that sets the
   version, replace the "not on npm yet" note in `packages/cli/README.md` with how to run it with `npx`, because that
   file goes to npm with the package. The CHANGELOG entry has the same note. Do step 2 right after the release.
2. **Publish from the released tag**, in a clean checkout, with Node 22.12 or later and your own npm account. For version 0.38.0:

   ```sh
   git fetch --tags && git checkout v0.38.0
   npm ci && npm run build && npm run release:check
   npm login
   npm publish --workspace packages/cli --access public --provenance=false
   ```

   For 0.38.0 itself, check out the commit on `main` that merged #682 instead of the tag: only the documentation
   changed after the tag, and the package's README there no longer says that it isn't on npm.

   `--provenance=false` is needed because npm can only make a provenance record in CI. Later versions, published by the
   workflow, have one.
3. **Try it** in an empty folder:

   ```sh
   printf ':value[1 + 2]\n' > page.md
   npx @vchernoy/activemd@0.38.0 check page.md   # OK
   ```

   npm can take a few minutes to show a new version. `ETARGET` or `No matching version` means wait and try again.
4. **Link trusted publishing.** On npmjs.com open the package, then Settings → Trusted publishing → GitHub Actions:
   organization or user `vchernoy`, repository `active-md`, workflow filename `publish.yml`, no environment. If the
   form lists allowed actions, allow `npm publish`.
5. **Hand it over to the workflow**, in a pull request: move `packages/cli` from `BY_HAND` to the end of `PACKAGES` in
   `scripts/publish-release.mjs`. In the same pull request remove the other "not on npm yet" notes (`README.md`, also its "Releasing" section,
   `AGENTS.md`, `docs/DESIGN.md`), and update this page and the comment at the top of `.github/workflows/publish.yml`.

A release between steps 2 and 5 doesn't publish the package. Repeat step 2 for that version, or leave the version out.

If step 5 is merged before step 4 is done, the next release publishes the other packages and fails on this one, before
the tag. Finish step 4 and re-run the failed workflow run: it skips what is already published from the same commit.
