# Local smoke and diagnosis checklist

Use this when reviewing a clean checkout of NEXORA before connecting a personal media library. It supplements the [origin hardening notes](ORIGIN-SCALING-HARDENING.md) and [maintainer audit](AUDIT-GLIDE-MAINTENANCE.md). This is a procedure to run, rather than a record of a newly completed integration, load or device test.

## Prepare a local-only instance

Use a maintained Node.js version meeting the project's `>=22` engine requirement. In a fresh checkout, create an `Entertainment` directory beside `server.js` and place only a small, authorized test file inside. Do not copy your entire personal library into a repository or test report.

```bash
npm ci
npm run check
npm audit --omit=dev --audit-level=high
HOST=127.0.0.1 PORT=3000 npm start
```

Windows PowerShell equivalent for the final command:

```powershell
$env:HOST = '127.0.0.1'
$env:PORT = '3000'
npm.cmd start
```

The normal application defaults to `0.0.0.0`. Binding to loopback here avoids exposing the test library to other devices. NEXORA has no built-in sign-in; do not publish a personal media origin directly to the internet.

## Verify the running instance

From another terminal, run these read-only requests (use curl.exe in Windows PowerShell):

```bash
curl --fail http://127.0.0.1:3000/api/health
curl --fail http://127.0.0.1:3000/api/diagnostics
curl --fail http://127.0.0.1:3000/api/library
```

The source's health response includes `success: true`, server name NEXORA, version 1.1.0 and status online. A healthy response alone does not prove the media library or transcoding works. Diagnostics may expose environment details; the library response may contain filenames. Keep both private.

- Open http://127.0.0.1:3000/ and verify that the test media appears, plays, seeks and stops.
- Check that closing playback stops unnecessary stream work; compare the active request counters before and after.
- If media discovery fails, check the location of `Entertainment`. If playback or previews fail, inspect the browser console and local server output, and check the relevant FFmpeg/FFprobe capability before changing any limits.
- Check the responsive navigation and keyboard controls. Stop the process with Ctrl+C.

Record the exact commit, Node/browser versions, commands, observed results and skipped checks. A local smoke check cannot establish physical-device performance, internet safety, or capacity under many concurrent visitors. The release manifest and prior audit artifacts remain historical evidence.
