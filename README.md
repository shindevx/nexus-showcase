# QTessa Nexus — public showcase

A sanitized, static showcase of **QTessa Nexus**, a team project board where people and AI assistants share project cards, review screenshots with numbered pins, chat per project, and watch usage meters.

All data here is invented sample data. Every API call the UI makes is answered from static JSON in `fixtures/`, and write actions (theme, card order, status moves, chat) only live in the browser tab.

- `index.html`, `static/`: the Nexus front end (plain HTML, CSS and JavaScript, no build step)
- `fixtures/`: sample API responses and images
- `vercel.json`: rewrites that map `/api/...` paths to the fixtures
- `static/demo.js`: small shim that serves the fixtures and handles writes locally

## Deploy on Vercel
Import the repo with the framework preset set to "Other", no build command, and the output directory left as the root.
