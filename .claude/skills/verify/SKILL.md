---
name: verify
description: Run the packaged Chrome extension in a visible Chrome against a fictional HTTPS app, with the real toolbar menu, side panel and permission prompt. Use to verify a change under extension/.
---

# Verify the extension by using it

The browser tests load a patched copy, because nothing there can press Chrome's
own permission prompt. This recipe runs the real package and presses it.

## Start

Needs `Xvfb`, `openbox`, `xdotool`, ImageMagick and `openssl` (from apt), and a
global Playwright with its Chromium. Work in an empty scratch folder. Port 443
must be free, so run as root in a container.

```bash
R=/path/to/saas-rebuild; export NODE_PATH=$(npm root -g) DISPLAY=:77
mkdir -p shots && python3 "$R/scripts/package_extension.py" ext.zip && unzip -q ext.zip -d ext
openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 30 \
  -subj "/CN=example.com" -addext "subjectAltName=DNS:*.example.com"
Xvfb :77 -screen 0 2800x1900x24 & sleep 1; openbox &
node "$R/.claude/skills/verify/app.mjs" &             # logs every request to requests.log
node "$R/.claude/skills/verify/drive.mjs" admin 9801 &  # prints "ready"
```

For a second person, start another display and `drive.mjs staff 9802` on it.

## Drive

Post JavaScript. Positions are for the 1400x950 window; look at a shot first.

```bash
curl -s --noproxy '*' --data-binary @- http://127.0.0.1:9801/ <<'JS'
const p = context.pages()[0]; await p.goto("https://app.example.com/"); await p.click("#go");
click(1282, 63); await wait(1200); click(1093, 224); await wait(2000); shot("panel");
JS
```

Then: tick (1069,463) and (1069,525), Scan (1128,597), Allow (863,260), and wait
until one tab is left. "Open the report" is at (1137,312).

## Worth driving

- Scan with no box ticked, and press Deny. Both must read nothing.
- Close the scan tab while `/quotes` is open (it is read for 6.5 seconds), then Continue.
- `printf 'div old' > mode` changes the app: `div` or `ul` picks the menu markup,
  `old` makes every invoice over three years old. Any mode adds a Marketing part
  with two empty screens.
- Answer in two report tabs at once. Add one staff file twice. Open a damaged file.
- `grep -E 'clear-demo|logout|90417|DELETE' requests.log`: a scan never causes one.
  Opening `/home` yourself sends a DELETE.

## Gotchas

- The side panel is not in `context.pages()`. Use `click` and `shot` there.
- In Chrome's file window, `type` the full path and press `key("Return")`.
- Files saved from the panel land in `/tmp/playwright-artifacts-*` without their name.
- `page.clock` changes the time in every tab, and so the date in file names.
- Deleting a scan removes the site permission, but Chrome does not ask a second time.
