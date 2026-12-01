# Email client behaviour — dated findings

This file records what mail clients really do to our templates. Before this file, these claims were in HTML head comments. There, they had no date, no message ID, and no method. At least two of them were wrong for months before a person examined them.

**The rule for each entry below: give a date, the message ID that you used for the verification, and the method.** If an entry cannot have all three, label it `UNVERIFIED`. Do not change an entry to `VERIFIED` because it sounds correct or because it was in the tree for a long time.

Status values:

| Status | Meaning |
|---|---|
| `VERIFIED` | We read it from a delivered message and recorded the ID. |
| `REFUTED` | A person said it was true. A test showed that it was false. |
| `UNVERIFIED` | It came from a template comment with no evidence. Use it only as a lead. Do not design for it before you examine it again. |

The message IDs are Gmail message IDs in `mirojas1524@gmail.com`. You can read them with the Gmail MCP `get_message`.

---

## The mark-rendering regression

This is the open investigation. For the live state, see `HANDOFF.md`. This section is only the table of evidence.

### Observation table

We read each row from the delivered message, not from a preview. For the May 25 and May 27 rows, the operator also made screenshots of the Gmail web UI that show the result.

| Date | Template | Recipient | Message ID | Mark | Profile |
|---|---|---|---|---|---|
| 2026-05-25 | availability-reminder | asthashie@gmail.com | `19e613bc6c209aa2` | **renders** | A |
| 2026-05-27 | rsvp-confirmation | niharikakrishnan@gmail.com | `19e69fe626a5da4d` | **renders** | A |
| 2026-06-19 | pre-meeting-reminder | asthashie@gmail.com | `19ee0c32df57e57a` | absent | B |
| 2026-07-14 | new-paper-announcement | self | `19f6102d80ec9876` | absent | B |
| 2026-07-26 | welcome-availability | self | `19fa177127522805` | absent | B |
| 2026-07-27 | welcome-availability | chary.priyanka@gmail.com | `19fa18c4cb061071` | absent | B |
| 2026-07-27 | MARK TEST (3 img variants) | self | `19fa1a54135fcf31` | absent | B |

### `VERIFIED` 2026-07-27 — the loss is whole-document, not image-specific

Method: we compared the full delivered bodies of `19e613bc6c209aa2` and `19e69fe626a5da4d` (mark present) with `19ee0c32df57e57a` (mark absent).

The messages without the mark are different from the messages with the mark in **four** ways at the same time, not in one way:

| Marker | Profile A (mark renders) | Profile B (mark absent) |
|---|---|---|
| `<img>` mark | present | absent |
| `href` form | plain (`https://wids-nyc-…`) | changed to go through `google.com/url?q=…&source=gmail&ust=…&sa=E` |
| `class` attributes | present, with Gmail namespaces `m_<id>…` | none |
| hidden preheader `<div>` | present | absent |

This is important. The description "the mark disappears" made the problem too narrow. The process that makes profile B damages the full document. It removes:
- the `<style>` block (and so no classes get a namespace)
- the preheader
- each `<img>`

A fix for the image only is a fix for one symptom of four.

### `VERIFIED` 2026-07-27 — the regression window is 2026-05-27 → 2026-06-19

Method: we got the `pre-meeting-reminder` batch of 2026-06-19 (six sends, `19ee0c*`) and read the delivered body of `19ee0c32df57e57a`.

That send is profile B. It went to a real member, `asthashie@gmail.com`. This is the same recipient as the send of 2026-05-25, which worked. Because of this, the time between the last good send and the first bad send is 24 days, not the two months that we recorded before.

### `VERIFIED` 2026-07-27 — recipient is not the variable

The send of 2026-07-27 to a real member (`19fa18c4cb061071`) lost the mark in the same way as the sends to self. Because of this, the idea "it breaks only when you send email to yourself" is false.

### `VERIFIED` 2026-07-27 — template design is not the variable

The 2026-05-25 send uses the old white-card `availability-reminder` design. The 2026-05-27 send is `rsvp-confirmation`, in the current paper-note family. The two show the mark. Four different templates fail.

### `VERIFIED` 2026-07-27 — `<img>` is stripped by tag, not by `src` scheme

Method: the MARK TEST message `19fa1a54135fcf31` had three variants in one message:
- a `cid:` inline attachment
- a remote `https` URL
- a `data:` URI

The delivered body had none of the three `<img>` elements. All three text labels stayed.

**No `src` scheme prevents this.** Do not use `cid:` as a fix.

### `VERIFIED` 2026-07-27 — a `cid:` part survives, orphaned

This finding uses the same message. The `cid:` PNG stayed as a real MIME part (`image/png`, `mark-reader-96.png`, live `attachmentId`). But no part of the body points to it, so it arrives as a separate paperclip attachment. This is worse than no mark, because the recipient gets an unexpected file.

### `VERIFIED` 2026-07-27 — the reader is not the one stripping images

Control: we read a Zoom visitor-pass email in the same mailbox in the same way. It kept `<img src="cid:qrcode">`, a remote `https` `<img>`, its own doctype, and its `<style>`. Because of this, the parser of the Gmail MCP does not cause the missing images in our sends.

### `VERIFIED` 2026-07-27 — the branding assets are live

`mark-reader-96.png` → `200 image/png 2283b`. `mark-reader-192.png` → `200 image/png 5081b`. A 404 does not cause the problem.

### `VERIFIED` 2026-09-02 — profile B is produced at draft creation, by the Gmail MCP `create_draft` path

**This answers the question "why".** The connector removes the content when it writes the draft. This occurs before a person opens the draft and before a send. The date and the compose window were never the cause.

Method:
1. We called `create_draft` with `htmlBody` and `body` for `availability-reminder` (paper_pending state).
2. We called `get_draft` with `messageFormat: "RAW"`. `get_draft` has this option, but `get_message` does not.
3. We decoded the `raw` field from base64url and then from quoted-printable.

The draft was `r-4555741430189389421`, message `1a0653edc864a7af`, to `annaagoha@gmail.com`. The operator also made a screenshot of the same unsent draft in the Gmail web UI on 2026-09-02. It showed no mark.

The stored HTML part compared with what we sent:

| Sent | Stored |
|---|---|
| `<!doctype>`, `<html>`, `<head>`, `<title>`, `<meta>` | removed — only the body content stays |
| `<style>` block, `<!--[if mso]>` conditionals, VML button | removed |
| each `<img>` (the mark) | removed — the `<td width="48">` cell is stored **empty** |
| each inline `<svg>` (card icons) | removed — the cells are stored empty |
| `class="…"`, `role="presentation"` | removed |
| `href="https://wids-nyc-…"` | changed to `https://www.google.com/url?q=…&source=gmail&ust=…&sa=E`, in the HTML **and** in the plain-text part |
| hidden preheader `<div>` | **kept**, without `opacity` and `mso-hide` |
| `bgcolor`, inline `style`, table layout, `&mdash;` text | kept |

The MIME headers show `Received: from … by gmailapi.google.com with HTTPREST`.

This is profile B, but with the preheader. The stored draft has the preheader, and delivered profile-B mail does not. Because of this, one more step removes the preheader (the Send of the composer, or the delivery). But the mark, the styles, and the classes are already gone before that step.

### `VERIFIED` 2026-09-02 — `<img>` is dropped by tag, whatever the `src`, `cid:` with a real inline part included

The draft was `r-3749716002901602761`, message `1a0654f51096d7ee`, to self, with the subject "MARK TEST via create_draft — cid / data / https (do not send)". It had three `<img>` in three labelled cells:
- `src="cid:mark.png"`, with the PNG sent as `attachments[0].inline = true`
- a `data:image/png;base64` URI
- the live `https` URL

In the stored HTML, all three cells are empty, with zero `<img>`. The PNG is stored as a real part (`Content-Disposition: inline; filename=mark.png`, `Content-ID: <ii_1a0654f4da2e9f73880>`), but nothing points to it. This is the same orphaned-attachment shape that we saw in delivered mail on 2026-07-27.

The operator made a screenshot of the Gmail compose window on 2026-09-02. The three labels show with nothing next to them. `mark.png (3K)` shows in the attachment tray as a plain file.

Result: **no image that the Gmail MCP writes into a draft gets to a recipient.** This includes the mark, the card icons, and QR codes. Do not spend more time on `src` schemes, asset hosting, or template markup. None of them can fix the problem.

### `VERIFIED` 2026-09-29 — `create_draft` keeps `bgcolor` and Unicode glyphs, drops `background-image`

Method: we called `create_draft` with `htmlBody` and `body` for `meeting-thanks`. We made this template for this path: it has no SVG, and it has `bgcolor` on each tint. Then we called `get_draft` with `FULL_CONTENT`. The draft was `r4948173521769847118`, message `1a0eb4c194106afb`, to two members (vibe_session #41 thanks).

The draft kept:
- each `bgcolor` attribute and its inline `background-color`
- the two magenta rules (one-cell tables)
- the card `border` and `border-radius`
- the `✦` and `●` glyphs
- the Charter and Geist font stacks
- the preheader

The draft removed `background-image:radial-gradient(...)` and `background-size` on the backdrop and on the card. The dot grid is gone before Send. This loss occurs when the connector writes the draft. It does not contradict the refutation of 2026-05-27 below, because the connector did not write that message.

Result: a template that uses Unicode glyphs and `bgcolor` arrives complete, except for the mark and the dot grid. Flat cream is the look of the connector path.

### `VERIFIED` 2026-09-02 — the date confound is broken; May's send path is the only unknown

The connector can have made each profile-B message in the table. The two profile-A messages (2026-05-25 and 2026-05-27) showed the mark. Because of this, the tool that wrote them was not this path in its current form. Nobody recorded that send path. The best explanation is that the draft tool changed between 2026-05-27 and 2026-06-19, not Gmail. Only the mechanism of May stays `UNVERIFIED`. We do not need that answer to fix the problem.

### What this means for getting the mark back

There are three options. The first is the best:

1. **Make drafts as raw MIME through the Gmail REST API.** This is now `scripts/gmail_raw_drafts.py`, documented in [`gmail-raw-drafts.md`](gmail-raw-drafts.md). `drafts.create` with `raw` keeps the MIME exactly. Because of this, the stored draft has the full template, with the mark as an inline `cid:` part. The operator still pushes Send, because the script has no send path. **One test remains:** does the compose window clean a raw-MIME draft again at Send? The runbook gives the procedure and a table to record the result.
2. **Paste the PNG into the compose window before Send.** Usually, Gmail keeps pasted inline images (`UNVERIFIED` here; examine it on one send). You must do this manually for each draft. It is a temporary fix.
3. **Use the text wordmark and remove the empty 48px cell** in mail that the connector drafts. Then the header does not show an empty space where an image is missing. The `WiDS NYC` / magenta rule / `AI READING GROUP` lockup stays complete.

The reminder batch of 2026-09-02 went out with option 3, but the cell was not removed.

### `UNVERIFIED` 2026-07-27 — the staged experiment draft may have no HTML part

`HANDOFF.md` names draft `r3011218909851369227` (`welcome-availability`, to `mirojas1524@gmail.com`) as the draft for the decisive test. For this draft, `list_drafts` with `DRAFT_VIEW_FULL` returned a `plaintextBody` and **no `htmlBody`**.

This is not conclusive. Possibly `list_drafts` does not return that field. Also, `get_thread` on the thread of the draft (`19fa1c376c719b34`) returns `The caller does not have permission`, so we could not do a second check.

Two details are important in all cases. The `plaintextBody` is the hand-wrapped `.txt` version, and its URLs **already go through `google.com/url?q=…&source=gmail`**. This is in a plain-text part, in a draft that nobody sent. Because of this, the process that changes the URLs runs at draft creation or before it, not at Send.

**Before you do the test, make sure that the draft has an HTML part.** If it does not, a send of the draft proves nothing about HTML. Then make the draft again with the `htmlBody` parameter of `create_draft`. The tool has this parameter.

---

## Refuted claims

The two claims below were in the head comment of `welcome-availability.html`, and people believed them for months. We record them here, so that nobody adds them again.

### `REFUTED` 2026-05-27 — "Gmail and Outlook strip the dotted-grid gradient"

The claim was: Apple Mail and iOS show an inline `background-image: radial-gradient(...)`, but Gmail and Outlook remove it and show flat cream.

This is false for Gmail web. Message `19e69fe626a5da4d` (`rsvp-confirmation`) uses the same technique: `background-image:radial-gradient(circle,#ddd4be 1px,transparent 1px)`. The screenshot of the operator shows the dot grid in the Gmail web UI. The delivered body keeps the declaration exactly.

Nobody tested Outlook. "Not tested" does not mean "removed".

**Other templates copied the meaning of this claim, but not its words.** `pre-meeting-reminder.html` removes the same dot grid for the same reason: "clients strip background-images". An earlier search looked for the exact words in the suite. It found only `welcome-availability`, and it concluded that the claim did not spread. That conclusion was wrong. The search matched strings, not the belief.

Because of this, the design change in `pre-meeting-reminder` uses a refuted reason. We added a note to the template. To add the grid again is design work, and we did not include it in this investigation on purpose.

Lesson: a search for the words of a wrong claim does not find the places that acted on that claim.

### `REFUTED` 2026-07-27 — "a `cid:` inline attachment is the only thing that would reach the recipient"

The claim had the note "(untested here)". We tested it, and it is false. See the MARK TEST entries above. All three schemes lose their `<img>` in the same way.

---

## Composition rules that follow from the above

These are the design limits to keep. Each rule is only as good as the finding that it uses.

### `UNVERIFIED` — every painted background needs a `bgcolor` attribute

This claim came from an earlier comment, with no message ID: the Gmail compose cleaner removes `background-color` from inline styles but keeps HTML attributes. Because of this, the recipient loses a color that is only in CSS. Before we added the attributes, these items lost their color:
- the sage vouch avatar
- the two magenta rules
- each panel tint

The CTA kept its color, because it already had `bgcolor`.

Partial support: the send of 2026-07-26 (`19fa177127522805`) showed all backgrounds correctly. This agrees with the attributes. But it shows only that no failure occurred. It is not a controlled test.

The rule today: use inline `background-color` for clients that support radius and gradients. Put `bgcolor` next to it for the cleaner. Never use one without the other. Because of this, a color bar cannot be a plain styled `<div>`. It must be a one-cell table, so that it has an attribute for the color.

### `UNVERIFIED` — no inline SVG anywhere

This claim came from an earlier comment, with no message ID: Gmail removes `<svg>` fully. Because of this, the Lucide glyphs from the design handoff showed nothing in a real Gmail draft. Reports said that Outlook and Yahoo did the same. Only Apple Mail was reliable.

The rule today: each icon is a hosted PNG or a Unicode character (`&#10003;` for the vouch check, `&#8594;` for the CTA arrows and the companion arrows). If a new icon needs real artwork, host a PNG in `web/public/branding/`, like the mark. But because of the `<img>` finding above, a hosted PNG does not get to profile-B recipients now either.

---

## Runbook errata

### `VERIFIED` 2026-07-27 — `scheduled_tasks/availability-chase.md` Step 5c is unfollowable

The step says "Send via Gmail MCP." The Gmail MCP has **no send tool**. It has only `create_draft` and `update_draft`. Because of this, nobody can do the step as written. It also contradicts `.claude/commands/wids-add-member.md:239`, which gives the correct limit.

Result for this investigation: the runbook is not evidence that a program sent a message.

---

## Blocked paths — do not burn time rediscovering these

| Path | State on 2026-07-27 |
|---|---|
| Raw RFC822 through the Gmail MCP | **Drafts: available.** `get_draft` accepts `messageFormat: "RAW"` and returns the base64url MIME (verified 2026-09-02, see above). Messages: still not available. `get_message` has only `MINIMAL`, `FULL_CONTENT`, `METADATA_ONLY`, and `PLAIN_TEXT`. |
| Raw RFC822 through Composio | The permission prompt refused `GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID` with `format:"raw"`. Also, the gmail toolkit is **not linked** (`composio connections list` returns only `eventbrite`, `discord`, `firecrawl`, `supabase`, `github`). |
| A program that sends email | **Not permitted, whatever the tools.** The operator's rule is that nothing here sends email as the operator. Every member message is a draft that a person sends. The Gmail MCP also has no send tool. Composio lists `GMAIL_SEND_EMAIL` and `GMAIL_SEND_DRAFT` on an account that is not linked, but these facts are not important. A link to the account would not make a send permitted. See [`transactional-emails.md`](transactional-emails.md). |
| `get_thread` on the thread of the staged draft | `The caller does not have permission`. |

We still read delivered messages through the parsed body of the MCP. We did a control test for that reader (see the Zoom entry). Now we can read drafts raw. That is how we found the mechanism on 2026-09-02.
