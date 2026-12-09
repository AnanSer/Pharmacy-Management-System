# Deployment and recovery

## Environments and ownership

Use dedicated Vercel, Render, and Supabase projects for each hosted environment. Seed only the fictional demo. Make the client’s organization the owner and payer for production, assign a technical operator with the access needed for support, and give billing, alerting, and account recovery responsibilities to named client contacts. Require MFA on provider accounts. Keep PostgreSQL credentials, certificates, dumps, and staff setup passwords in approved secret storage.

Use a Vercel plan that permits commercial use, paid Render compute for the live API, and a Supabase backup tier based on customer-approved recovery objectives. A proposed starting point for this single pharmacy is a maximum one hour of data loss and four hours to resume checkout. Validate those objectives with the manager, compare Supabase recovery features with the expected recovery window, and record costs and owners before purchase. A sub-day data loss target generally requires point-in-time recovery or an independently tested equivalent. [Vercel Hobby terms](https://vercel.com/docs/plans/hobby) · [Render free service limits](https://render.com/docs/free) · [Supabase backups](https://supabase.com/docs/guides/platform/backups)

## Provision the stack

1. Create the demo and production projects in nearby regions. Keep preview deployments pointed at the demo API and database. Give the demo its own secrets and only fictional records.
2. From `backend/`, link the Supabase CLI to the intended project and review `supabase db push --dry-run` before `supabase db push`. An administrator can also apply the checked-in migration with `psql`; record the applied migration in the environment’s migration history. Keep the `pharmacy` schema private.
3. Run `backend/supabase/provision-api.sql` as the database administrator once in each project. Set the role password interactively and configure Render to connect as `pharmacy_api`. Use the Supabase session pooler on port 5432 if Render needs IPv4. The pooler username uses the role and project reference, for example `pharmacy_api.PROJECT_REF`. Enable verified TLS with the provider’s CA. Supply its base64-encoded PEM as `DATABASE_CA_BASE64` and keep SSL parameters out of the URL. [Supabase database connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres) · [Render connection guide](https://render.com/articles/how-to-connect-a-render-service-to-supabase-postgres)
4. Create the paid Render web service using `render.yaml`. Configure exact `WEB_ORIGIN`, store name and address, `CURRENCY=ETB`, and `STORE_TIMEZONE=Africa/Addis_Ababa`. Start with `APP_CHECKOUT_ENABLED=false` in production. Set `APP_ENV=demo` and `ENABLE_DEMO_LOGIN=true` only on the fictional seeded service.
5. Create a Vercel Vite project with root `frontend/`. Set `VITE_API_URL` to the matching Render HTTPS service URL and deploy. Verify cross-origin access from the approved frontend origin and keep any real deployment credentials server-side.
6. Run `npm run bootstrap` on a trusted host or one-off job with the deployment configuration and a strong initial manager password. Remove the bootstrap variables after use. Bootstrap the demo separately with `npm run bootstrap -- --demo`.
7. Configure an independent HTTPS check of `/api/health` every five minutes, with alerts after two consecutive failures to the named operator and a backup contact. Test the alert and recovery notifications. The endpoint returns 503 when the pharmacy schema or its connection is unavailable. Avoid payload or Authorization-header logging for authentication, sales and imports.

## Upgrade and recover

- Record the app commit, migration IDs, restore point and deployment owner before each release. Apply migrations first to a staging project with representative data, run the workflow tests and verify staff access and balance reconciliation. Schedule production changes with the manager. Keep migrations backwards-compatible where practical.
- For an application regression, pause new checkout while investigating an uncertain state. Roll back each affected deployment to the last compatible Vercel and Render releases, then verify sign-in, health, balances and a controlled transaction in staging. Confirm schema compatibility before rollback.
- For a data incident, record the incident and latest confirmed receipt, stop production writes, preserve a copy of the affected database and any transactions after the proposed restore point. Use the Supabase restore workflow to recover into an isolated project. Validate staff sign-in and compare sales, refunds, payments and movements to independent exported reports. Switch endpoints only after the client approves reconciled recovery. Revoke restored sessions before reopening access and re-enter missing transactions exactly once. [Supabase restore guide](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
- For hosted acceptance, perform the same restore drill on the demo or a sanitized staging dataset. Record the source restore time, elapsed time to verified checkout, and variance from the agreed objectives. Confirm that client backups are accessible by the designated operator.

Check the following batch balance reconciliation on both the source snapshot and restored target. The query should return zero rows.

```sql
select b.id, b.lot
from pharmacy.batches b
left join pharmacy.movements v on v.batch_id = b.id
group by b.id
having b.sellable <> coalesce(sum(v.sellable_delta), 0)
    or b.quarantined <> coalesce(sum(v.quarantine_delta), 0);
```

## Ethiopian receipts and go-live

The Ministry of Finance’s VAT proclamation contains tax-invoice provisions, and the Ministry of Justice lists the VAT regulation and its recent amendment. Have the pharmacy’s Ethiopian accountant or tax adviser confirm registration, item-level tax treatment, the required fiscal device or electronic invoicing process, and whether the app’s sales record can accompany the approved receipt. Obtain a blank or redacted example and confirm layout, numbering, correction and record retention rules. Keep production checkout disabled until those requirements are met and the manager approves the pilot. [VAT Proclamation No. 1341/2024](https://www.mofed.gov.et/media/filer_public/af/45/af45af2f-7959-4e8b-b736-9494dda9f017/vat_proclamation_no_1341-2016_with_annex.pdf) · [VAT Regulation No. 570/2025](https://justice.gov.et/en/law/570-2025-value-added-tax-regulation/) · [VAT Regulation Amendment No. 596/2026](https://justice.gov.et/en/law/የፌዴራል-የተጨማሪ-እሴት-ታክስ-ደንብን-ለማሻሻል-የወጣ-የሚኒስትሮች-ምክር-ቤት-ደንብ-ቁ/)

If the client needs prescriptions, patient records, controlled-medicine registers, government reporting, or a fiscal integration, confirm the applicable rules and scope those workflows before collecting associated data or relying on them at the till.
