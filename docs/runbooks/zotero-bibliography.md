# Zotero bibliography runbook

This repo can publish the papers that the WiDS NYC AI Reading Group read to the public Zotero group library (`ZOTERO_GROUP_ID=6540956`). The bibliography is the permanent library of record. Each Zotero item keeps the metadata of a paper. A child note keeps the WiDS context, for example:
- the meeting date
- the leader
- the topic
- the companion URL

## Code paths

| Code path | Role |
|---|---|
| `scripts/zotero_push.py` | The CLI and importable functions for a push of one paper and for CSV backfills. |
| `scripts/zotero_api.py` | The Zotero item and note payloads, and the pyzotero create and lookup calls that `zotero_push` makes. |
| `migrations/009_papers_zotero_item_key.sql` | Adds `papers.zotero_item_key`, the local idempotency marker. |
| `.claude/commands/wids-make-companion.md` | The old fallback command. It starts the push after it updates `papers.companion_url`. |
| `.claude/commands/wids-zotero-retry.md` | The operator recovery command for a failed push of one paper. |
| `docs/superpowers/specs/wids-zotero-historical-readings.csv` | The input of the historical readings for the one-time backfill. |
| `tests/zotero_push_test.py` | Unit tests for idempotency, CLI exits, and backfill behavior. |
| `tests/zotero_api_test.py` | Unit tests for the context note, the item payloads, and the correlator lookup. |

## Current integration status

The supported path to make a companion is Paper Pal in the member portal (`/new` -> `/papers/<id>`). The automatic Zotero hook is still in the deprecated `/wids-make-companion` fallback command. Because of this, **the portal does not push the papers that Paper Pal makes**.

If the public bibliography must stay current after you save a Paper Pal companion, run the same script manually:

```sh
uv run scripts/zotero_push.py --paper-id=<paper_id> --meeting-id=<meeting_id>
```

Run it only after `papers.companion_url` has a value. If not, the Zotero child note has no companion link.

## One-time setup

1. Apply the migrations through `009_papers_zotero_item_key.sql` or later. The current migration set includes this column.
2. At zotero.org, set the Zotero group to public with closed membership. All people can read the library, but only invited operators can write.
3. Make a Zotero API key with write access to group `6540956`.
4. Add these values to the operator shell or to `web/.env.local`:

   ```sh
   SUPABASE_DB_URL=postgresql://...
   ZOTERO_API_KEY=...
   ZOTERO_GROUP_ID=6540956
   WIDS_PROD_HOST=https://wids-nyc-reading-group-assistant.vercel.app
   ```

`scripts/zotero_push.py` loads `web/.env.local` first. Process environment variables replace the values from that file.

## Push one paper

Use this command after the paper row, the meeting row, and the companion URL exist:

```sh
uv run scripts/zotero_push.py --paper-id=42 --meeting-id=7
```

Exit codes:

| Code | Meaning | Operator action |
|---|---|---|
| `0` | The script made the Zotero item, found an existing item, or skipped because `papers.zotero_item_key` already had a value. | No action. |
| `1` | The push failed after the configuration loaded. If possible, the script writes a `command_log` failure row. | Read stderr. Correct the cause. Then run `/wids-zotero-retry <meeting-id>`. |
| `2` | A CLI argument, an environment variable, or the CSV path is missing. | Correct the local command or configuration. Run it again. |

When the push is successful, the script prints:

```text
Zotero push: paper <paper_id> -> item <item_key>
```

## What the script sends to Zotero

The script gets the metadata from `papers.url` in this sequence:

1. It normalizes the URL:
   - It changes `http` to `https`.
   - It changes hostnames to lowercase.
   - It changes `arxiv.org/pdf/<id>[.pdf]` to `arxiv.org/abs/<id>`.
   - It removes arXiv query strings.
   - It removes query strings that contain `needAccess`.
2. For an arXiv URL, it calls the arXiv Atom API and makes a Zotero `preprint`.
3. For a different URL with a DOI in the path, it calls CrossRef. It maps the CrossRef type to a Zotero item type.
4. For all other URLs, it gets the page and looks for a `<meta name="citation_doi" content="...">` tag. If one of these occurs, it uses the DB row:
   - a timeout
   - a response other than 200
   - a response that is not HTML
   - no tag
5. If no remote metadata source works, it makes a Zotero `webpage` from `papers.title`, `papers.authors`, `papers.abstract`, `papers.venue`, and `papers.year`.

The Zotero item always has the tag `WiDS NYC Reading Group` and the `extra` correlator `wids_paper_id:<paper_id>`. An arXiv item also has `arXiv:<id>` in `extra`.

The child note is HTML. The script leaves out each missing field. It does not show the field as `None`:

```html
<p><strong>WiDS NYC Reading Group</strong></p>
<ul>
  <li><strong>Meeting:</strong> Thursday, March 12, 2026</li>
  <li><strong>Leader:</strong> Michelle Rojas</li>
  <li><strong>Topic:</strong> LLM Security / Adversarial ML</li>
  <li><strong>Companion:</strong> <a href="https://.../papers/12">https://.../papers/12</a></li>
</ul>
```

The script shows meeting dates in `America/New_York`.

## Idempotency and recovery

Two checks prevent duplicate entries in the bibliography:

1. If `papers.zotero_item_key` has a value, the script returns that value immediately.
2. If the DB column is null, the script searches Zotero for `wids_paper_id:<paper_id>` before it makes a new item. If it finds the item, it writes the key to `papers.zotero_item_key` and exits with success.

If the push of one paper fails, the script writes a `command_log` row with:

- `source='slash_command'`
- `name='/wids-make-companion:zotero-push'`
- `status='failure'`
- `error='<ExceptionType>: <message>'`

To recover, run:

```text
/wids-zotero-retry <meeting-id>
```

That command finds `meetings.paper_id` and runs the script again. It writes a `/wids-zotero-retry` success row only when the retry exits with `0`.

## Historical backfill

The enriched historical CSV is at:

```text
docs/superpowers/specs/wids-zotero-historical-readings.csv
```

To see a preview without a write, run:

```sh
uv run scripts/zotero_push.py \
  --from-csv=docs/superpowers/specs/wids-zotero-historical-readings.csv \
  --dry-run
```

To do the live backfill, run:

```sh
uv run scripts/zotero_push.py \
  --from-csv=docs/superpowers/specs/wids-zotero-historical-readings.csv
```

In backfill mode, the script:

- needs `SUPABASE_DB_URL` for a dry run
- also needs `ZOTERO_API_KEY` and `ZOTERO_GROUP_ID` for live writes
- commits each successful row separately
- continues after a row fails, and returns exit `1` if one or more rows failed
- makes notes with no companion links, because the historical readings are older than the Paper Pal companion pages

## Troubleshooting

| Symptom | Check |
|---|---|
| `missing env var ...` | Set the variable in `web/.env.local` or export it in the shell. The process environment replaces the values in the file. |
| An item in Zotero looks like a duplicate | Search the `extra` field of the Zotero item for `wids_paper_id:<paper_id>`. Compare it with `papers.zotero_item_key`. If the DB key is missing, the script can write it when you run it again. |
| An item has poor metadata | Make sure that `papers.url` is an arXiv URL, has a DOI, or shows `citation_doi`. If not, the DB fallback is correct. If necessary, improve the `papers` metadata before you run the script again. |
| The child note has no topic | Look at `paper_topics` for the paper. The note uses only existing topic rows. It does not guess topics. |
| The child note has no companion link | Make sure that `papers.companion_url` has a value before the push, and that `WIDS_PROD_HOST` has no slash at the end. |
| The retry fails again and again | Read the newest `command_log` failure row and stderr. These failures give exit `1`: a Zotero 4xx or 5xx, an arXiv or CrossRef network failure, or credentials that are not valid. |

## Local verification

Run the two test files:

```sh
uv run pytest tests/zotero_push_test.py tests/zotero_api_test.py -v
```

If the dependencies are not synced, use the inline test command from the test header:

```sh
uv run --with pytest --with responses --with "psycopg[binary]" --with pyzotero \
  pytest tests/zotero_push_test.py tests/zotero_api_test.py -v
```
