# SMTP auth setup: Resend + Cloudflare + Supabase

**Companion to:** [SMTP design spec](../superpowers/specs/2026-05-13-smtp-auth-rate-limits-design.md)

The built-in SMTP of Supabase sends a maximum of about 2 emails each hour for the full project. When many members sign in at the same time, this limit stops some of them. This runbook tells the operator how to set up **Resend** as a custom SMTP provider, with a domain registered at Cloudflare.

**One-time work:** about 45 minutes, plus 5–15 minutes for DNS propagation.
**Cost:** about $10 each year for the `.org` domain. The Resend free tier is sufficient for this group.

**Prerequisites:**
- a Cloudflare account
- access to the production Supabase project
- write access to the repo, to update the deployment URL in the template after the deploy

---

## a) Register the domain

1. Go to [Cloudflare → Domain Registration](https://dash.cloudflare.com/?to=/:account/registrar).
2. Search for `wids-nyc-reading-group.org`. Click **Register**.
3. Complete the checkout (about $7.50 for the first year, about $10.13 for each renewal year).
4. The domain is now in your Cloudflare account. Cloudflare sets up its DNS automatically. You do not need to change the nameservers.

---

## b) Sign up for Resend and verify the domain

1. Make a free account at [resend.com](https://resend.com).
2. Go to **Domains** → **Add Domain**.
3. Enter `wids-nyc-reading-group.org`. Accept the default `send.` subdomain. Resend will verify `send.wids-nyc-reading-group.org`.
4. Resend shows 4 DNS records to add: 1 SPF TXT, 1 MX, 1 DKIM TXT, and 1 DMARC TXT. Keep this tab open.
5. In a different browser tab, go to Cloudflare Dashboard → `wids-nyc-reading-group.org` → **DNS** → **Records**. For each of the 4 records in Resend, click **Add record**. Copy the **Name** field and the **Content** field exactly.
6. **Caution:** for each of the 4 records, set the proxy status to **DNS only** (grey cloud, not orange). The orange-cloud proxy of Cloudflare damages TXT records and MX records. This is the most frequent DNS error here.
7. Go back to the Resend tab. Click **Verify DNS Records**. Propagation usually takes 5–15 minutes. Wait until all 4 records show a green check mark. Then go to the next step.

If the verification stays red after 30 minutes:
- Make sure that all 4 records use the grey cloud (DNS only).
- For the DKIM TXT record, make sure that the long value is **one continuous string**. Sometimes the Cloudflare text box divides a long value across lines and does not tell you. This breaks the record.

---

## c) Make the Resend SMTP API key

1. In Resend, go to **API Keys** → **Create API Key**.
2. Give it the name `supabase-smtp-prod`. If you have more than one Supabase project, use `supabase-smtp-<project-name>`.
3. Permission: **Sending access**.
4. Domain: limit the key to `wids-nyc-reading-group.org`.
5. Click **Create**. **Copy the key immediately.** Resend shows it only one time.
6. Save the key in your password manager with the label `Resend SMTP — WiDS NYC`.

---

## d) Set up Supabase SMTP

1. Go to your Supabase project → **Authentication** → **SMTP Settings**.
2. Set **Enable Custom SMTP** to ON.
3. Fill in the fields:
   - **Host:** `smtp.resend.com`
   - **Port:** `465`
   - **Username:** `resend`
   - **Password:** the API key from step (c)
   - **Sender email:** `noreply@wids-nyc-reading-group.org`
   - **Sender name:** `WiDS NYC Reading Group`
4. Do **not** set **Reply-To**. Replies go to an address that no person reads. Some email clients can send the reply back to the sender. This is on purpose. Members contact the operator on WhatsApp or Slack.
5. Click **Save**.

---

## e) Deploy the brand assets and paste the email template

1. **Make sure that the mark assets are on the live deployment.** Open the current Vercel preview URL or production URL, with `/branding/mark-reader-192.png` at the end. Example:
   ```
   https://wids-nyc.vercel.app/branding/mark-reader-192.png
   ```
   The Reader mark must show or download (this changes with the browser). If you get a 404, the assets are not deployed. Make sure that the Vercel build included `web/public/branding/`.
2. **Find the correct mark URL** for the email template:
   - If the custom domain is connected to Vercel, use `https://wids-nyc-reading-group.org/branding/mark-reader-192.png`.
   - If not, use the Vercel deployment URL (for example, `https://wids-nyc.vercel.app/branding/mark-reader-192.png`).
3. **Open the template file** [`assets/emails/template/magic-link.html`](../../assets/emails/template/magic-link.html). Find the `<img>` tag. Replace the placeholder `https://YOUR-DEPLOY-URL/branding/mark-reader-192.png` with the URL from step 2.
4. Copy all the contents of the changed file.
5. Go to Supabase Dashboard → **Authentication** → **Email Templates** → **Magic Link**. Set the editor to **HTML** mode. Paste.
6. Set the editor to **plain-text** mode. Paste the contents of [`assets/emails/template/magic-link.txt`](../../assets/emails/template/magic-link.txt) exactly.
7. Change the **subject line** to: `Sign in and keep reading`
8. Click **Save**.

**Keep the HTML and plain-text files the same:** each time you update the text, paste the two files (`magic-link.html` and `magic-link.txt`). If you change the greeting, the expiry, the quote, or a different visible string in one file, make the same change in the other file. For the procedure to change the quote, see [`docs/email-quotes.md`](../email-quotes.md).

**We strongly recommend that you commit the real URL to the repo.** After the paste is successful, make a follow-up commit. In that commit, replace the `YOUR-DEPLOY-URL` placeholder in `assets/emails/template/magic-link.html` with the real URL that you used. If you do not do this, the repo file stays incomplete. The next operator must then find the correct URL again, and cannot read it from the source.

---

## f) Smoke test

1. Open the deployment in an **incognito** browser window.
2. On the sign-in page, enter your own email. The email must be on the member roster. Click **Send me a link**.
3. Look in your inbox within 60 seconds. Make sure that:
   - The email comes from `WiDS NYC Reading Group <noreply@wids-nyc-reading-group.org>`.
   - It is in the **Inbox**, not in Spam.
   - The subject is `Sign in and keep reading`.
   - The inbox preview text is `One-tap link. Works once, expires in 60 minutes.`
   - The Reader mark shows. It is not a broken-image icon.
   - The CTA button is sage green with white text: "Sign in and keep reading →".
   - The footer shows `WiDS NYC AI Reading Group`, with no mailto link.
4. Click the CTA. You must arrive at `/dashboard`, signed in.
5. In Resend Dashboard → **Emails**, the test email shows with the status `delivered`.

Do the check in at least these three clients:
- Gmail web
- Gmail iOS
- Apple Mail on macOS

If the mark image does not show in one of these clients, stop. Examine the asset URL again (see "Members see a broken-image icon" in section g).

---

## g) Troubleshooting

| Symptom | Probable cause | Fix |
|---|---|---|
| "Verify DNS" in Resend stays red after 30 minutes | The Cloudflare proxy is still on (orange cloud) for one or more of the 4 records. | Set all 4 records to grey-cloud DNS only. |
| Email goes to Spam | Cloudflare divided the DKIM TXT value across lines. | Edit the DKIM record again. Paste the value as one continuous string. |
| The Supabase test email says "SMTP error" | The API key has extra spaces at the start or end from the copy and paste. | Make a new API key. Paste it again carefully. Save. |
| Members see a broken-image icon in place of the mark | The `<img src>` URL still has the `YOUR-DEPLOY-URL` placeholder, or `mark-reader-192.png` is not in the deployment. | Update the URL as in step (e). Make sure that the asset is available at the URL. |
| A click on the magic link goes to a 404 | `<vercel-url>/auth/callback` is not in Supabase → Auth → URL Configuration → Redirect URLs. | Add the redirect URL, as in the existing portal setup. |
| Suddenly, no member can sign in | The Resend daily quota is used (100 each day on the free tier in 2026-05; see the current limits at [resend.com/pricing](https://resend.com/pricing)). | Wait for the reset at midnight UTC, or upgrade Resend. Until then, use the built-in SMTP with the rollback procedure below. |

---

## h) Do it again for each project (for `/wids-simulate-cycle`)

The SMTP settings in Supabase apply to **one project only**. If you make a separate Supabase project for `/wids-simulate-cycle` smoke tests, do steps (c) and (d) again for that project:

1. In Resend → API Keys, make a second key with the name `supabase-smtp-simulation`.
2. In the simulation Supabase project, set the same SMTP fields. Use this new API key as the password.
3. Use the same domain (`wids-nyc-reading-group.org`) again. Resend verifies a domain for each Resend account, not for each Supabase project.

You do not need to make the DNS records or the email template again. All Supabase projects that use this Resend account share them.

---

## Rollback (if magic-link sign-in breaks at the cut-over)

1. Go to Supabase Dashboard → **Authentication** → **SMTP Settings**. Set **Enable Custom SMTP** to **OFF**. Save.
2. Supabase goes back to its built-in SMTP. This SMTP has a rate limit, but it works.
3. Send a message to the active members on WhatsApp or Slack: *"sign-in is being reconfigured — message me directly if you need access in the next hour."*
4. Find the cause in Resend → **Emails** or **Logs**.
5. When the problem is fixed, enable Custom SMTP again. Do the smoke test in step (f) again.

The rollback is **not destructive**. It does not change the database or member data. The switch takes effect in less than 60 seconds.
