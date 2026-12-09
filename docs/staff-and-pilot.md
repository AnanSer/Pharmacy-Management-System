# Staff and pilot guide

## Confirm the current manual workflow

Ask the manager and a cashier to demonstrate a delivery, sale, count discrepancy, return, and day-end reconciliation. Request their blank or redacted stock sheet and receipt. For each SKU, agree on the unit purchased, the single unit sold, and the exact conversion. Confirm whether opened boxes can be sold, how expiry dates are recorded, and which circumstances require quarantine or write-off. Agree on which payments staff record and how they check each against their till or provider totals.

## Start the shift

- A manager creates a separate account for each employee in **Staff access**. Send the initial password through an approved secure channel. Revoke staff access when an employee leaves. Revocation ends existing sessions.
- In **Opening stock**, download the CSV template. Use one row per SKU and batch and repeat identical catalog details for multiple batches of a SKU. Record prices in cents, quantities as whole units, dates as YYYY-MM-DD, and quantity units as `purchase` or `selling`. Record expired opening stock as `quarantine`.
- Preview the file and correct every row error. Reconcile counts by batch and disposition against a physical count. Enter the signed count reference and confirm the import before recording other stock movements. Export the resulting batch balances and retain them with the approved count sheet.
- In **Receiving**, record the received quantity, purchase or selling unit, batch, expiry, disposition, and delivery reference. In **Inventory → Batches**, use **Adjust count** to record counted regular and quarantine quantities and the reason.

## Checkout, reversal, and close

- In **Point of sale**, select the items and quantity, collect payment using the approved method, and select **Record payment**. Print the receipt or open it again from **Sales & returns**.
- If checkout cannot confirm the receipt, use **Retry confirmation** for the same cart and check **Sales & returns** before re-entering any sale. A retry reuses the original checkout key.
- A manager opens the original receipt to record a partial return by sold batch or to void a same-day unmodified receipt. Confirm the refund and disposition, and include the reason. Use the original receipt and linked reversal for reconciliation. Keep returned medicine in quarantine unless the pharmacy’s procedure authorizes a different disposition.
- From **Daily reports**, compare gross sales, refunds, net, and payment totals against cash and manual payment records. Enter confirmed amounts and explain differences. Close only after staff finish posting business-day activity. Export sales, refunds, payments, movements, and receipt batch allocations as needed. Save dated exports with the end-of-day records.

## Internet outage

Follow the client-approved downtime and fiscal receipt procedures. Record each permitted offline sale on a sequential manual record with time, staff member, item, quantity, batch if identifiable, payment method, and amount. Keep a copy with the till record. When service returns, look for any pending sale in **Sales & returns** before posting. If an original record is missing, have the manager post it once, cross-reference the new receipt with the manual record, and document differences in sale date or batch allocation against the actual offline record. Where batches differ, use audited count corrections with the original manual reference and reconcile the register totals before closing. Have the manager agree this process, including outages that cross midnight, before launch.

## Pilot acceptance

Use fictional data and the pharmacy’s actual receipt printer. Have a manager and cashier complete the following cases and record the operator, business date, receipt or movement reference, observed result, and sign-off.

1. Import opening CSV rows on a blank pilot database, including a purchase-unit conversion and an invalid row. Confirm the valid preview and retain the reconciled opening count.
2. Receive two lots of a medicine. Sell a quantity that spans both and verify earliest eligible expiry is used first.
3. Try selling expired and quarantined stock, and submit two checkouts for the last available units. Verify only the eligible quantities can be sold.
4. Record an audited count discrepancy, an approved same-day void, and a partial return to quarantine. Confirm the original receipt remains visible and excess returns are rejected.
5. Compare payment totals and exports against the till. Confirm close, and verify the closed business date blocks additional activity.
6. Test revoked credentials, print on the actual printer, and rehearse the outage and restore procedures.

Record the manager, billing and support owners, approved recovery objectives, inventory count approval, fiscal receipt acceptance, and verified restore evidence. Agree how staff contact support and approve an actual go-live date before enabling production checkout.
