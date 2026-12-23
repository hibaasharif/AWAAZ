# Translation + intent on typed native-language commands (2026-12-16 14:03)

Sentences drafted with an AI assistant (see report: pending native-speaker review). No speech recognition in this test.

| Language | Correct action types | Types + key parameters | Median translation ms | Median intent ms |
|---|---|---|---|---|
| Urdu | 8/10 | 7/10 | 1242 | 7084 |
| Punjabi | 6/10 | 3/10 | 1312 | 9079 |
| Pashto | 8/10 | 6/10 | 945 | 7884 |
| Sindhi | 6/10 | 5/10 | 1294 | 10836 |
| Balochi | 2/10 | 1/10 | 274 | 5936 |

| Lang | ID | Machine translation | Actions | OK |
|---|---|---|---|---|
| ur | c01 | Ahmed bought a sewing machine for 12,000 rupees and paid 2,000 rupees. | purchase.record | no |
| ur | c02 | Who didn't pay this month? | report.pending_dues | yes |
| ur | c03 | Add fifty packs of tea at four hundred rupees per packet | stock.add | yes |
| ur | c04 | Send a reminder to Sanaa. | reminder.send | no |
| ur | c05 | How much I sold today | report.daily_sales | yes |
| ur | c06 | Bilal gave him fifteen hundred rupees. | payment.record | yes |
| ur | c07 | I paid the electricity bill thirty-five hundred rupees | payment.record | no |
| ur | c08 | Who's my best customer this month? | report.best_customer | yes |
| ur | c09 | Give Ahmed a discount of Rs 500 on his previous bill. | invoice.discount | yes |
| ur | c10 | How will the weather be tomorrow? | unrelated | yes |
| pa | c01 | Ahmed gave 12 thousand rupees for the sewing machine and he would give 2 thousand rupees | payment.record, payment.record | no |
| pa | c02 | This month, I don't pay any money. | expense.record | no |
| pa | c03 | Give me five packs at 400 rupees per packet. | stock.add | no |
| pa | c04 | And give them a reminder. | reminder.send | no |
| pa | c05 | Today I can see | report.daily_summary | no |
| pa | c06 | Balaam paid fifteen hundred rupees. | payment.record | no |
| pa | c07 | I'd pay a hundred rupees for the electricity bill. | payment.record | no |
| pa | c08 | Who's my best customer this month? | report.best_customer | yes |
| pa | c09 | Give Ahmed a discount of Rs 500 on his previous bills. | invoice.discount | yes |
| pa | c10 | How will the weather be tomorrow? | unrelated | yes |
| ps | c01 | Ahmed bought a sewing machine for 12 thousand rupees and paid 2 thousand rupees | purchase.record | no |
| ps | c02 | Who hasn't paid this month | report.pending_dues | yes |
| ps | c03 | Fifty packs of tea added four hundred rupees per packet | stock.add | yes |
| ps | c04 | Send a reminder | reminder.send | no |
| ps | c05 | How much did I sell today | report.daily_sales | yes |
| ps | c06 | Balal paid Rs.1500 | payment.record | no |
| ps | c07 | I paid another 3,500 rupees for electricity. | payment.record | no |
| ps | c08 | Who is my best customer this month? | report.best_customer | yes |
| ps | c09 | Ahmed was given a discount of Rs 500 on his last one. | invoice.discount | yes |
| ps | c10 | How the weather will be tomorrow | unrelated | yes |
| sd | c01 | Ahmed bought a sewing machine for Rs 12,000 and paid Rs 2,000 | purchase.record | no |
| sd | c02 | No money is paid this month | expense.record | no |
| sd | c03 | Add fifty packs of tea at Rs 400 per packet | stock.add | yes |
| sd | c04 | and sent a warner to Sanaa, | reminder.send | no |
| sd | c05 | How much did I sell today? | report.daily_sales | yes |
| sd | c06 | "Bible of fifteen hundred rupees". | product.create | no |
| sd | c07 | I paid Rs 3,500 for the electricity bill. | payment.record | no |
| sd | c08 | Who is my best client this month? | report.best_customer | yes |
| sd | c09 | Give Ahmed a discount of Rs 500 on his last bill | invoice.discount | yes |
| sd | c10 | How will the weather be tomorrow? | unrelated | yes |
| bal | c01 | Ahmed owes twelve thousand rupees to him for the purpose of delivering two thousand rupees in the metal machine. | expense.record | no |
| bal | c02 | The moon did not give rise to much gold. | unrelated | no |
| bal | c03 | Count to forty five packs of blues four hundred rupees. | stock.add | no |
| bal | c04 | Press any key to continue. | unrelated | no |
| bal | c05 | The worm scratched my cheek with a knife. | unrelated | no |
| bal | c06 | Ballistics gives fifteen percent of the calories. | unsupported | no |
| bal | c07 | I am going to turn the snow into a three thousand five hundred rupees. | unsupported | no |
| bal | c08 | A month ago, I was the one who would beat me the most. | unrelated | no |
| bal | c09 | Ahmed is an AI singer. He trains five hundred rupees. | expense.record | no |
| bal | c10 | The season of the bane had come to an end. | unrelated | yes |