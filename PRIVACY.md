# Privacy and limits

Counterfoil is an independent receipt checker for one shop. It never signs a transfer, connects to a wallet or asks for a secret. No advertising, analytics or customer account is required.

## What stays here

The local SQLite file contains the shop name and public receiving address, ticket labels, memos, times, amounts, matched and pending receipt identifiers, and the history of checks. It does not store customer names or sending addresses. Keep names and other personal details out of ticket labels and public memos.

This is a single-user installation. Anyone who can reach this server or read the data volume can access sales. Use a private computer, leave remote access off and keep exports private. Closing a shift retains records so a transaction cannot be matched twice on this installation. Erasing the local database or volume removes that protection. Sales and checks CSV files must be deleted separately.

## What leaves this computer

Practice tickets use invented data. The separate “Check Mainnet” diagnostic requests public ledger data, samples up to 100 payment records and, when available, checks one transaction by ID. For a payment with no memo it tests three scenarios against temporary tickets in memory. The cashier decision in this test is simulated. The interface receives only aggregate counts, ledger information and test verdicts. No test tickets or customer identifiers are stored by the diagnostic.

Live setup looks up your public receiving address. While the live counter is visible with waiting tickets, the server requests up to 200 recent records about every ten seconds. A receipt lookup sends a transaction ID. The server checks a no-memo transfer again when the cashier confirms it. These read-only requests go to api.mainnet.minepi.com, which sees the requested address or identifier and your network address. Choose practice only at installation to turn off these requests.

## What a match means

Automatic matching requires a successful single-operation incoming native Pi™ payment with the exact destination, amount, public ticket memo and time window. A cashier match without a memo records the operator’s decision following a separate wallet check. Neither identifies a customer, proves delivery or confirms your balance.

Missing data, unsupported or late transfers, clock differences, offline periods or multiple candidates require a separate wallet review. Never ask someone to pay again based only on an unmatched ticket.

Pi™ and Pi Network™ are trademarks of Pi Community Company. Counterfoil is independent.
