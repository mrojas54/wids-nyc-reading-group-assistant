# Raw-MIME Gmail drafts: `scripts/gmail_raw_drafts.py`

This is the drafting path that can keep the mark. When the Gmail MCP `create_draft` writes a draft, it cleans the body. It removes every `<img>`, `<svg>`, `<style>`, class, and Outlook conditional. It also changes every href. Because of this, no draft from the MCP shows the WiDS mark (`email-client-behavior.md`, `VERIFIED 2026-09-02`).

The Gmail REST API `drafts.create` with a `raw` message keeps the MIME exactly as it is. This script makes that MIME and writes the draft.

**The script never sends email.** These files have no send call:
- the script
- its sign-in module (`scripts/gmail_oauth.py`)
- its reminder renderer (`scripts/reminder_manifest.py`)

The script also has no CLI verb that sends. If a person adds a send call to one of these files, `tests/gmail_raw_drafts_test.py` fails. The operator opens Gmail Drafts and pushes Send, the same as for an MCP draft. The rule in `README.md` and `transactional-emails.md` does not change.

**About the scope.** Google has no OAuth scope for drafts only. The narrowest scope that can write a draft is `gmail.compose`, and that scope also *lets* a program send email. The script does not use that permission. If you do not accept this risk, do not run `auth`. The paste-before-Send procedure in `email-client-behavior.md` needs no credential.

## One-time setup (on the operator's computer, about 10 minutes)

1. **Make a Google Cloud project.** Go to <https://console.cloud.google.com> → New project. Use a name of your choice, for example `wids-drafts`.
2. **Enable the Gmail API.** Go to APIs & Services → Library → Gmail API → Enable.
3. **Set up the OAuth consent screen.**
   1. Go to APIs & Services → OAuth consent screen → External.
   2. Set the app name to `WiDS drafts`. Use your email for the two contacts. Push Save.
   3. Under *Test users*, add `mirojas1524@gmail.com`.

   Note: Testing mode is satisfactory. But a refresh token for a test user lasts only 7 days, so you must run `auth` again each week. To prevent this, publish the app. A single personal account does not need verification.
4. **Make an OAuth client.**
   1. Go to APIs & Services → Credentials → Create credentials → OAuth client ID.
   2. Set the application type to **Desktop app**. Push Create.
   3. Download the JSON file. Keep it in a private location, for example `~/.config/wids/gmail-client.json`.

   **Never commit this file.**
5. **Authorize one time:**

   ```bash
   export WIDS_GMAIL_CLIENT_SECRET=~/.config/wids/gmail-client.json
   uv run python -m scripts.gmail_raw_drafts auth
   ```

   A browser opens on the consent screen. Make sure that the browser is signed in as the operator. Approve the request. The script writes the refresh token to `~/.config/wids/gmail-token.json` with mode 600.

The two environment variables are optional. `--client-secret` and `--token` do the same thing.

## Usage

### One draft

```bash
uv run python -m scripts.gmail_raw_drafts create \
  --to niki@example.com \
  --subject "We need you now more than ever — to have dinner with us" \
  --html out/niki.html --text out/niki.txt \
  --from "Michelle Rojas <mirojas1524@gmail.com>"
```

`--mark` sets how the email shows the mark:

| mode | result |
|---|---|
| `cid` (default) | The message holds the PNG as an inline part. The script changes the template's `<img src="https://…/mark-reader-192.png">` to `src="cid:wids-mark"`. |
| `https` | The script does not change the HTML. The mark loads from Vercel when the reader opens the email. |
| `none` | The script removes the mark `<img>`. The 48px cell stays. |

`--dry-run DIR` writes `.eml` files and does not connect to Gmail. Open a file in a mail client to examine it. After a real run, you can also use `inspect`. For each recipient, the dry run writes `<stem>.eml`. The manifest uses `<stem>.html` and `<stem>.txt` for the same recipient. To pair a draft with its source files, match the part of the name before the extension.

#### Retries and partial failures

For a temporary failure (a transport error, 429, or 5xx), the script makes a maximum of three attempts, including the first call. It waits a short random time between attempts. `find_paper_suggest` uses the same policy. The script does not try again after a fixed refusal (a 4xx other than 429).

If a `batch` fails part of the way, the error gives three lists:
1. the recipients that already have a draft
2. the recipient that failed
3. the recipients that the script did not try

Remove the first list from the manifest and run it again. Do not run the full batch again. Each draft is a separate request, and Gmail cannot find duplicates.

#### Malformed input

The script reports a malformed input as `error: … is not valid JSON` and stops with exit code 1. It never shows a traceback. Examples of malformed input:
- a truncated `client_secret.json`
- a token that a person edited by hand
- a manifest with an extra comma

If a token file parses but does not agree with the schema that this tool writes, the script says so and tells you to run `auth`.

### The reminder batch (the manual chase step of today)

```bash
# 1. who + what — recipients.json: [{"first": "Niki", "email": "…"}, …]
#    tokens.json: the non-recipient tokens (stats.*, deadline.soft, links.*,
#    operator.displayName, cta.*). quote.* is filled in for today if absent.
uv run python -m scripts.gmail_raw_drafts reminder-manifest \
  --recipients recipients.json --tokens tokens.json \
  --state paper_pending --out /tmp/reminders

# 2. nine drafts, one call
uv run python -m scripts.gmail_raw_drafts batch --manifest /tmp/reminders/manifest.json
```

`reminder-manifest` renders in `scripts/reminder_manifest.py`. It uses the same helpers as `scripts.render_email_previews`. These helpers do four things:
1. They resolve the blocks.
2. They add the shared fragments.
3. They remove the HTML comments.
4. They replace the tokens.

Because of this, the draft has the same body as the preview. For a different template, render it with its own composer. Then use `create` or `batch` with the files.

### Read a draft again

```bash
uv run python -m scripts.gmail_raw_drafts inspect --draft-id r-1234567890
```

The command shows how many of these items the *stored* body has:
- `<img>`
- `<svg>`
- `<style>`
- `class=`
- changed hrefs

It also shows each image part with its Content-ID. If a draft from this script has zero `img`, then Gmail cleans the API path too.

## The remaining test

All the verified facts are about what the connector stores. One fact is not known: **does the compose window keep a raw-MIME draft unchanged when you push Send?** Do this test one time:

1. Run `reminder-manifest` for one recipient (yourself). Then run `batch`.
2. Run `inspect` on the draft. You must see `img 1`, `cid 1`, `style 1`, and an `image/png` part with `Content-ID: <wids-mark>`.
3. Open Gmail Drafts and open the draft. Do not edit it. Push Send.
4. Read the delivered message with the Gmail MCP `get_message` (`FULL_CONTENT`). Look for `<img` in the HTML and for the mark on the screen.

| Delivered mail | Conclusion | Record it as |
|---|---|---|
| The mark shows | The API path is the fix. Move member drafts to this script. | `VERIFIED` in `email-client-behavior.md`, with the message ID |
| The mark does not show | The composer cleans the email again when you push Send. Raw drafts do not help. Only paste-before-Send or the text wordmark stay as options. | same |

The result answers the last open question in `HANDOFF.md`.

## Files that this script uses

- `~/.config/wids/gmail-client.json`: the OAuth client. Keep it private. Never commit it.
- `~/.config/wids/gmail-token.json`: the access token and refresh token, mode 600. To cancel the token, remove the app "WiDS drafts" at <https://myaccount.google.com/permissions>.
- No file in the repo. The script reads only the templates and the branding PNG.
