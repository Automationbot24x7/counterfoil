# Counterfoil

Two customers order the same coffee for 1.25 Pi. The first receipt is genuine. Does it also pay for the second coffee?

Counterfoil checks incoming Pi™ payments against individual shop tickets. A receipt that has already been counted points back to the original sale, even in a later shift. The till runs on one trusted computer. It can read public records but cannot sign transfers, hold funds or identify a payer.

[Check the two tickets](docs/03-Tickets.jpg) · [See the shift report](docs/04-Shift-report.jpg) · [Inspect a Mainnet check](docs/06-Receipt-tests.jpg) · [Privacy](PRIVACY.md)

![The coffee shop has two 1.25 Pi tickets and a receipt that has already been counted.](docs/02-Duplicate.jpg)

## Try it without a wallet

Run `npm start` with Node.js 24 or newer, then open [the local counter](http://127.0.0.1:4387/). No package installation or API key is required. Run `npm test` for the offline tests. The app starts in a practice coffee shop with invented receipts.

1. On **#104**, select **Reuse a receipt** and then **Compare tickets**. Ticket #102 already used the same transfer. The total stays at **2.70 Pi**.
2. Return to #104 and choose **Correct payment**. The total becomes **3.95 Pi**.
3. Choose **Sell another** and keep the 1.25 Pi price. Select **No memo**. The amount matches, but the ticket stays open.
4. Choose **Compare receipt** and simulate the cashier check. After assignment, **Shift report** shows **3.95 Pi** matched by memo and **1.25 Pi** assigned by the cashier. Download **Sales CSV** and **Checks CSV** separately.
5. Close the shift and create a new 1.25 Pi ticket. Reuse a receipt again. The original shift is still available and the new shift total stays at zero. **Restart demo** restores the practice example. Live records are separate.

## Run a public check

Select **Check Mainnet** and **Run live check**. The app reads the latest ledger and a sample of up to 100 public payment records. When a suitable direct payment is available, it compares the record to a separate transaction lookup on the same public API.

If a payment without a memo is available, **See three receipt tests** runs the same matcher against temporary tickets in memory. Equal price and destination trigger a hold. Increasing the requested price by 0.0000001 Pi triggers a mismatch. After a simulated cashier assignment, presenting the receipt in the next shift triggers a duplicate warning. No test alters the shop or moves funds. Samples vary. The counts describe the current sample only.

## Check a shop payment

Use one installation per shop and receiving address. Select **Open live till** and supply a short shop name and the shop’s public Mainnet receiving address. The address is fixed for this installation. Verify the entire address in your wallet. Never provide a passphrase, private key or customer details.

Create a sale before payment. If the customer’s wallet supports public text memos, ask for the exact seven-character memo on the ticket. Keep the live counter visible. While there are open tickets, Counterfoil checks recent records approximately every ten seconds. It reads up to four pages of 50 records. If the scan cannot cover the full window, automatic matching pauses and the till suggests a transaction lookup.

| Evidence | Result |
| --- | --- |
| One successful, single-operation native payment from another wallet, with the exact destination, amount, ticket memo and eligible ledger time | The ticket can match automatically. |
| Previously used transaction ID | Shows the original ticket and leaves the new total unchanged. |
| Exactly the right amount and destination, but no memo | Use **Check transaction ID** with the full 64-character ID. Compare it in the receiving wallet and establish which sale it belongs to independently. An explicit cashier decision triggers a fresh lookup. |
| Another memo, multiple operations, wrong destination, underpayment, overpayment, expiry or incomplete records | Leave the sale unresolved and check the wallet separately. |

The ticket window is 30 minutes. Amounts use integer units with seven decimal places. A public receipt can be seen by anyone. A match cannot prove a customer’s identity, delivery or the shop’s balance. Never request a second payment based only on an unmatched ticket.

## Storage and deployment

The server binds to loopback by default and stores SQLite data under `.desk` or `DATA_DIR`. Use `MAINNET_ENABLED=off` for practice only. The live shop and the optional diagnostic make read-only requests to `api.mainnet.minepi.com`. See [Privacy and limits](PRIVACY.md) or open [the local privacy page](http://127.0.0.1:4387/privacy).

For a manual container build from this directory, run the following commands.

```sh
docker build -t counterfoil:1.0.0 .
docker run --name counterfoil -d -p 127.0.0.1:14387:4387 -v counterfoil_data:/data -e MAINNET_ENABLED=on counterfoil:1.0.0
```

Open [the container counter](http://127.0.0.1:14387/). Keep the named volume across upgrades. If installed through SoloHost, use its controls and avoid running a second copy on the same port. The health endpoint is `/health`.

Anyone who can reach the server can control this till. Keep it on a trusted private computer with remote access off. Keep the data volume and exports private. Receipt reuse checks depend on the retained local history. Deleting that history or starting a separate installation removes that protection.

Pi™ and Pi Network™ are trademarks of Pi Community Company. Counterfoil is independent.


## Installation files

The [SoloHost package](solohost/) maps loopback port 14387 to the counter and keeps the database in a named volume. The installer offers a practice-only mode. [Version 1.0.0](https://github.com/users/Automationbot24x7/packages/container/package/counterfoil) supports Linux containers on amd64 and arm64.

To use the published image outside SoloHost, run this from a clean copy of the project with Docker Compose. The command below starts the counter in practice-only mode. To allow read-only Mainnet requests, replace `off` with `on` before running it. Keep the port and volume mapping in the supplied file.

```sh
MAINNET_ENABLED=off docker compose -f solohost/docker-compose.yml up -d
```

The [release run](https://github.com/Automationbot24x7/counterfoil/actions/runs/52549077573) built and tested the two platforms independently. The image index digest is `sha256:17ce10348d43695ccc8a01f156b78b3802a78a21fca261a9dc4fbba183650431`.

[Counter](docs/01-Counter.jpg) · [Public ledger sample](docs/05-Mainnet-check.jpg) · [Phone layout](docs/07-Mobile.jpg)

See the [app license](LICENSE), [runtime notices](notices/) and [installation template license](solohost/LICENSE).
