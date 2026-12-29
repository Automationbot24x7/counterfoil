# Privacy and limits

Counterfoil is an independent receipt checker for one shop. It never signs a transfer, connects to a wallet or asks for a secret. No advertising, analytics or customer account is required.

## What stays here

The local SQLite file contains your shop name and public receiving address, ticket labels and codes, amounts, times, receipt identifiers, ledger numbers, assignments and check history. It includes eligible incoming payments seen during a shift, even if unrelated to a sale. A dedicated shop receiving address is best. Counterfoil does not retain sending addresses or unrecognised public memo text. Never put personal details in ticket labels or public memos.

Anyone who can reach this server or read the data volume can access sales. Use one trusted computer and leave remote access off. Shift history protects against receipt reuse only while it is retained on that installation. Erasing the local database or volume removes the history. Delete exports and backups separately.

The optional private backup includes the entire live shop and its receipt history. It is unencrypted. Store it securely. Its checksum detects accidental changes and cannot establish who created it. Restore only your own backup on a fresh installation. Check all later receipts separately before trading.

## What leaves this computer

Practice tickets use invented data. The separate “Check Mainnet” tool reads public ledger data, samples up to 100 payment records and checks up to two transfers by ID. It creates temporary tickets after observing the transfers, copying a public memo for one test and simulating a cashier decision for another. It returns only aggregate counts, ledger information and test outcomes. It saves no customer identifiers or tickets.

Live setup checks your public receiving address. With open tickets or the Incoming view visible, the server can request up to 200 recent records about every ten seconds. Opening the current shift report also prompts a check. An individual lookup or cashier assignment sends a transaction ID for verification. These read-only requests go to api.mainnet.minepi.com, which sees the requested address or identifier and your network address. Choose practice only at installation to disable these requests.

## What a match means

Automatic matching requires a successful single-operation incoming native Pi™ payment with the exact destination, amount, public ticket memo and time window. A cashier match records a separate human decision after a wallet check and a fresh lookup. Neither identifies a customer, proves delivery or confirms your balance. An unassigned transfer may be unrelated to any ticket. Never reassign or refund one solely because amounts agree.

Missing data, unsupported or late transfers, clock differences, offline periods or multiple candidates require a separate wallet review. Never ask someone to pay again based only on an unmatched ticket.

Pi™ and Pi Network™ are trademarks of Pi Community Company. Counterfoil is independent.
