# NHI Security: dashboard with example data

The same dashboard, with a made-up company in it. It needs no backend, no database and no account: the answers come from `public/example`, inside the browser. Use it to look around, to show it to others and to review the design.

```sh
docker compose up -d --build        # then open http://localhost:3001
```

or, with Node 22:

```sh
npm ci
npm run build && npm start          # or: npm run dev
```

On the sign-in page choose one of four people: Elena is an administrator, Priya approves fixes, Aisha works on findings, Daniel only looks. Each sees what that role may do.

## What works in it

- Every page, tab, filter, search and report, for all platforms or for some.
- Everything somebody can change: findings, fixes, approvals, one-click fixes, alerts, decisions about a threat investigation, users and settings. To see a fix through, write it as Aisha and approve it as Priya. Changes are kept until the tab is closed. Nothing leaves the browser.
- Dates move along, so the last read is always a moment ago. Only the cases under Threat investigation keep theirs, because they are about logs of a certain time.

Nothing here touches a real platform, so connecting one, reading one, testing an access or uploading logs is refused with a sentence that says so. Do not enter real passwords or data: nobody looks at them, and nothing protects them.

## How it differs from the real dashboard

Only by these files; everything else is the same code.

| | |
|---|---|
| `src/lib/send.ts` | hands requests to `src/example` instead of the network |
| `src/example/` | answers them, with the rules of the backend |
| `src/proxy.ts` | there is no backend to pass `/api` on to |
| `src/app/login/template.tsx` | the four people on the sign-in page |
| `public/example/` | the recorded company |
