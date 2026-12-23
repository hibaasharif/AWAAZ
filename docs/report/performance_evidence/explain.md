# EXPLAIN evidence (2026-12-16T10:48:09.844Z, MongoDB 8.0.40, 20000 invoices / 20 businesses)

| Query | Mode | Plan | Index | Keys examined | Docs examined | Returned | ms |
|---|---|---|---|---|---|---|---|
| Invoice list (latest 50 of one business) | collection scan (no index) | SORT > COLLSCAN | — | 0 | 20000 | 50 | 7 |
| Invoice list (latest 50 of one business) | with index | LIMIT > FETCH > IXSCAN | tenantId_1_date_-1 | 50 | 50 | 50 | 0 |
| Invoice by number | collection scan (no index) | COLLSCAN | — | 0 | 20000 | 1 | 5 |
| Invoice by number | with index | FETCH > IXSCAN | tenantId_1_invoiceNumber_1 | 1 | 1 | 1 | 0 |
| Pending dues (balance > 0) | collection scan (no index) | COLLSCAN | — | 0 | 20000 | 666 | 6 |
| Pending dues (balance > 0) | with index | FETCH > IXSCAN | tenantId_1_balance_1 | 666 | 666 | 666 | 1 |
| A customer's unpaid bills (payment allocation) | collection scan (no index) | SORT > COLLSCAN | — | 0 | 20000 | 13 | 6 |
| A customer's unpaid bills (payment allocation) | with index | FETCH > IXSCAN | tenantId_1_customerId_1_date_-1 | 20 | 20 | 13 | 0 |
| Customer portal: my invoices across businesses | collection scan (no index) | SORT > COLLSCAN | — | 0 | 20000 | 20 | 6 |
| Customer portal: my invoices across businesses | with index | LIMIT > FETCH > IXSCAN | customerPhone_1_date_-1 | 20 | 20 | 20 | 0 |
| Customer by spoken name | collection scan (no index) | COLLSCAN | — | 0 | 1000 | 1 | 0 |
| Customer by spoken name | with index | FETCH > IXSCAN | tenantId_1_nameNormalized_1 | 1 | 1 | 1 | 0 |