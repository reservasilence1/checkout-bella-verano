<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

- Keep the imported storefront as React-rendered markup in the index route with state-driven controls; do not execute the archived DOM-repair or tracking scripts, because their backend and consent context are absent.
- Preserve the imported CSS cascade through centralized OKLCH tokens and the source Button variant so source appearance survives framework conversion.
- Keep imported media as asset pointers. Create Pagap charges and query their status only in server functions through the linked connector gateway; derive amounts from the server-side catalog and never retry charge creation automatically because Pagap has no idempotency.
- Keep the real PIX presentation separate from checkout state, show only provider-returned EMV payloads, and display payment confirmation only after Pagap reports `paid`.
- Pass the existing checkout summary into the payment presentation and scope payment styling to its wrapper, so cart totals stay shared and earlier checkout steps remain unchanged.

- Report each Pix charge to UTMify server-side (waiting_payment on creation, paid once Pagap confirms) using stored order rows in utmify_orders; UTMify failures never block checkout.
- Every Pix creation reserves an attempt through the `pix_rate_limit_*` database functions (keyed by HMAC of the hosting-provided IP and of an HttpOnly visitor cookie) before calling Pagap, and counters reset only where Pagap's own status reports `paid`; the page only mirrors the server's answer, because a limit enforced in the browser can be bypassed.
- Keep gateway administration in the password-only /painel module; verify the encrypted session and request origin in every management mutation, because a hidden page is not an authorization boundary.
- Resolve the gateway per checkout from Cloud settings before creating a charge, and persist the original provider with each new transaction before returning it; never reroute existing Pix when settings change, and keep POST creation single-attempt until provider idempotency is documented.
- Keep sale reporting independent of the open payment page: the `pix-sales-catch-up` App Workflow re-checks unreported orders with the provider, because the buyer may leave before the page sees the payment and the provider webhook may not be registered.

- Persist original attribution before a non-idempotent charge request and link the gateway registry to that order; report confirmed statuses through private per-order event records with database leases and durable workflow retries, so external outages and closed browsers do not lose sales.
- Authenticate Pagap webhooks with HMAC-SHA256 over timestamp and raw body, persist minimal receipts before acknowledging, and verify against the original provider in a workflow; raw webhook status and browser state never authorize payment.
