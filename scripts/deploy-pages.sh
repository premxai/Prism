#!/usr/bin/env bash
# Builds the static demo for GitHub Pages and pushes dist/ to the gh-pages branch.
set -euo pipefail
repo=${1:-premxai/prism}
name=${repo#*/}
npx vite build --base="/$name/"
rm -rf .pages && mkdir .pages
cp -r dist/. .pages/
printf '' > .pages/.nojekyll
cd .pages
git init -q -b gh-pages
git add -A
git -c user.name="Capy" -c user.email="capy@scrapybara.com" commit -qm "Static demo build"
git push -f "https://github.com/$repo.git" gh-pages
