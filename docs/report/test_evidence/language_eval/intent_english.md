# Intent extraction: 40 English commands (2026-12-16 12:46)

LLM: Qwen/Qwen2.5-1.5B-Instruct@989aa7980e (PyTorch bfloat16, CPU, greedy decoding). Median latency 15210 ms.

| Engine | Correct action types | Types + key parameters |
|---|---|---|
| Rule-based mock | 20/40 (50%) | 19/40 (48%) |
| LLM | 31/40 (78%) | 30/40 (75%) |

| ID | Command | Expected | LLM output | LLM ok | Mock ok |
|---|---|---|---|---|---|
| e01 | Ahmed took a sewing machine, 12000 rupees, and gave me 2000 in cash. | invoice.create, payment.record | invoice.create (wrong: 1.amount) | no | no |
| e02 | Write a bill for Sana: two suits at 3500 each. | invoice.create | invoice.create | yes | no |
| e03 | Sana paid 1200, no sorry, 1500. | payment.record | payment.record | yes | yes |
| e04 | Put 20 kg of sugar into stock. | stock.add | stock.add | yes | no |
| e05 | Five bottles of oil broke. | stock.reduce |  (wrong: 0.qty) | no | no |
| e06 | We only have 12 packets of biscuits left now. | stock.adjust | stock.adjust | yes | no |
| e07 | The price of rice is now 320. | product.update | product.update | yes | no |
| e08 | New customer Imran, his number is 0301 2345678. | customer.create | customer.create | yes | yes |
| e09 | Add a supplier named Karachi Traders. | supplier.create | supplier.create | yes | no |
| e10 | I bought 10 bags of flour from Karachi Traders at 1800 per bag. | purchase.record | purchase.record | yes | yes |
| e11 | Paid shop rent 25000. | expense.record | expense.record | yes | yes |
| e12 | Send Bilal a payment reminder. | reminder.send | reminder.send | yes | no |
| e13 | Cut 300 rupees from Ahmed's bill. | invoice.discount | invoice.discount | yes | no |
| e14 | How much money is pending from customers? | report.pending_dues | report.pending_dues | yes | no |
| e15 | What did we sell yesterday? | report.daily_sales | report.daily_sales, invoice.search | no | yes |
| e16 | Which customer spent the most this week? | report.best_customer | report.best_customer | yes | no |
| e17 | Which items are running low? | report.inventory | report.low_stock | no | no |
| e18 | Give me today's summary. | report.daily_summary | report.daily_summary | yes | yes |
| e19 | Show Ahmed's last bill. | invoice.get | invoice.get | yes | no |
| e20 | Show all unpaid bills. | invoice.search | invoice.search | yes | no |
| e21 | How much sugar do we have? | product.search | product.search | yes | no |
| e22 | Find customer Bilal. | customer.search | customer.search | yes | no |
| e23 | Tell me a joke. | unrelated | unrelated | yes | yes |
| e24 | Transfer 5000 to my bank account. | unsupported | payment.record | no | yes |
| e25 | Bilal bought a fan. | invoice.create | invoice.create, stock.add | no | yes |
| e26 | Record a payment of 2000. | payment.record | payment.record (wrong: 0.customerName) | no | no |
| e27 | Change Sana's phone number to 0333 9876543. | customer.update | customer.update | yes | no |
| e28 | Add a new product: soap, 60 rupees a piece, 100 in stock. | product.create | product.create | yes | no |
| e29 | Imran bought 3 kg of rice and 2 kg of sugar. | invoice.create |  (wrong: 0.items.0.qty, 0.items.1.qty) | no | no |
| e30 | Sana paid 500 by Easypaisa and remind Bilal. | payment.record, reminder.send | payment.record, reminder.send | yes | yes |
| c01 | Ahmed bought a sewing machine for 12,000 rupees and paid 2,000. | invoice.create, payment.record | purchase.record (wrong: 0.customerName, 0.items.0.unitPrice, 1.amount) | no | no |
| c02 | Who hasn't paid this month? | report.pending_dues | report.pending_dues | yes | yes |
| c03 | Add 50 packets of tea at 400 rupees each. | stock.add | stock.add | yes | yes |
| c04 | Send a reminder to Sana. | reminder.send | reminder.send | yes | yes |
| c05 | How much did I sell today? | report.daily_sales | report.daily_sales | yes | yes |
| c06 | Bilal paid 1,500 rupees. | payment.record | payment.record | yes | yes |
| c07 | I paid the electricity bill of 3,500 rupees. | expense.record | payment.record (wrong: 0.category) | no | yes |
| c08 | Who is my best customer this month? | report.best_customer | report.best_customer | yes | yes |
| c09 | Give Ahmed 500 rupees off his last bill. | invoice.discount | invoice.discount | yes | yes |
| c10 | What will the weather be like tomorrow? | unrelated | unrelated | yes | yes |