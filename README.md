# Counterfoil

Two iced lattes cost **2.50 Pi**. Two payments total **2.50 Pi**. Both carry the memo for ticket **#104**. Would you hand over the drink for **#105**?

Counterfoil matches incoming Pi™ payments to shop tickets. It flags a receipt presented twice and two separate payments that name the same ticket. The till runs on one private computer. It never connects to a wallet, holds funds or signs transfers.

[Watch the walkthrough](https://youtu.be/D45tS-CCxPc) · [Compare two tickets](docs/03-Tickets.jpg) · [Review a payment](docs/09-Assignment.jpg) · [See the archived shift](docs/10-Archive.jpg) · [Check Mainnet](docs/06-Receipt-tests.jpg) · [Privacy](PRIVACY.md)

![Two payments total 2.50 Pi. Both name ticket 104, so ticket 105 still needs a receipt.](docs/08-Lunch-rush.jpg)

## Try the lunch rush without a wallet

Open Counterfoil in SoloHost. To run from source with a current release of Node.js 24 or newer, run `npm start` in the project folder and open [the local counter](http://127.0.0.1:4387/). There are no packages to install or API keys to enter.

The app opens on **Incoming** at Monsoon Coffee. All receipts in this exercise are invented. Select **Replay** to start over.

1. Follow the two lines to **#104**. **Ordered** and **Incoming** each show **2.50 Pi**. **Matched sales** stays at **0.00 Pi** because both transfers name the same ticket.
2. Select **Review payment 1**. Only #104 fits. Tick the box to simulate verifying the payment and sale separately, then select **Recheck and assign to #104**.
3. Look for **One counted. One held.** The cashier has matched **1.25 Pi**. The extra **1.25 Pi** stays unassigned and #105 still needs a receipt. “Held” means excluded from sales. No funds move.
4. Select **View shift report**. **Receipts CSV** shows the extra payment, **Sales CSV** lists the tickets and **Checks CSV** records decisions. Select **Close shift**, acknowledge the warning and select **Close and start next shift**. The exercise opens the archived report. **Needs review** stays with that shift and its exports.

### Two more practice cases

- **One payment, two possible tickets.** From the exercise, select **Incoming → No memo case → Review payment**. The payment fits two tickets with the same price. Neither is preselected. Choose a ticket, simulate the separate check and select **Recheck and assign**. The other ticket stays open.
- **One receipt presented twice.** Select **Counter** to open the separate practice till. If you have changed it, use **Restart demo** first. On #104, select **Reuse a receipt → Compare tickets**. Ticket #102 already used the receipt, so the total stays at **2.70 Pi**. Select **Back to ticket #104 → Correct payment** to reach **3.95 Pi**. **Replay the lunch rush** returns to the first exercise.

## Check Mainnet without a shop

With read-only checks enabled, select **Check Mainnet → Run live check**. Counterfoil samples up to 100 public records from `api.mainnet.minepi.com` and looks up as many as two transfers by ID on the same API. The screen shows the ledger, counts and test results. If either type is missing, select **Check again** for a later sample.

| Public payment | First check | Change one detail | Replay next shift |
| --- | --- | --- | --- |
| Text memo | Copied memo matches | One changed character fails | Blocked |
| No memo | Same price and destination require review | A difference of 0.0000001 Pi fails | Blocked after simulated assignment |

The test builds temporary tickets **after** observing the transfers and simulates the cashier decision. It tests the matching rules without recording a real sale, moving funds or changing shop history.

## Run a shop

Select **Open live till** and enter the shop name and public Pi receiving address. Compare the full address with your receiving wallet before selecting **Check address and open**. Counterfoil sends the address to the Mainnet API. Once set, the address is fixed for this installation. Never enter a secret or passphrase.

- **Before payment**, select **New sale**, enter the item and price, then select **Create ticket**. Ask for the exact seven-character code only if the sender’s wallet supports a public text memo. Keep personal details out of the memo. Automatic matching requires one successful, single-operation native Pi payment from another wallet with the correct destination, amount and memo within the 30-minute ticket window.
- **Without a memo**, review the payment in **Incoming**. Expand **Full transaction ID**, compare it with the receiving wallet and independently confirm the sale before choosing a ticket. The till looks up the transfer again before recording a cashier match. To check an individual receipt from an open ticket, use **Check transaction ID** and paste the full 64-character ID.
- **While trading**, keep the counter visible with open tickets or view **Incoming**. The app checks up to 200 recent records about every ten seconds. An incomplete scan pauses automatic matching. Check the receiving wallet separately for gaps, delays, extra payments or uncertain matches before closing. Archived tickets cannot accept later payments.

A public transaction ID cannot establish who paid. A match cannot prove delivery or confirm your balance. Never request a second payment or issue a refund solely because a ticket remains open.

## Reproduce the checks

Run these commands in the source folder. The tests use temporary data and require no running till. For the full suite, use a shell with `MAINNET_ENABLED` unset so the simulated shop routes are available.

| Command | Evidence |
| --- | --- |
| `npm test` | Run the offline test suite. |
| `node test/proof.mjs` | Exercise the live till code with invented payments and HTTP blocked. Verify the cashier decision, all three exports and rejection of the same receipt next shift. |
| `node test/proof.mjs --mainnet` | Repeat the optional public checks. A pass requires a fresh sample and all six results. |
| `npm run verify:history` | Back up and restore 10,000 synthetic sales from 300 shifts. Reusing a receipt from shift 1 leaves shift 301 at 0.00 Pi. |

Add `--json` to either `proof.mjs` command for structured output. The public check reports missing, stale, disabled or unavailable evidence separately from a failed assertion.

## Protect receipt history

Use one trusted installation per receiving address. Anyone reaching the server can control the till. Keep remote access off and retain the SQLite volume across upgrades. The source server uses loopback and stores data in `.desk` or `DATA_DIR`. Select **Practice only** in SoloHost or set `MAINNET_ENABLED=off` before starting the source server to disable Mainnet requests. See [Privacy and limits](PRIVACY.md).

On the live counter, select **Shop address → Save private backup**. Protect the unencrypted backup and CSV exports outside the project. The live **Sales CSV** includes full transaction IDs. CSV exports cannot restore the till.

For a source installation, stop the till and create a sibling folder named `private`. From the source folder, run `node history.mjs backup ../private/shift-01.json`. Choose a new filename each time.

To recover, keep the old till stopped. Place your own backup beside a **fresh installation** in its sibling `private` folder. From the new source folder, run `node history.mjs restore ../private/shift-01.json` with the destination’s `DATA_DIR`. Restore refuses to overwrite a live shop. Reconcile later receipts against the wallet before reopening. Only retained history protects against reuse.

Pi™ and Pi Network™ are trademarks of Pi Community Company. Counterfoil is independent.


## Installation files

The [SoloHost package](solohost/) maps loopback port 14387 to the counter and keeps the database in a named volume. The installer offers a practice-only mode.

[Version 1.1.0](https://github.com/users/Automationbot24x7/packages/container/package/counterfoil) supports Linux containers on amd64 and arm64. The [release run](https://github.com/Automationbot24x7/counterfoil/actions/runs/52560755979) built and tested both platforms. The image index digest is `sha256:46c549adcb565f142b4660ae63447847b60b8f4ed6fe038b2cb6bed2b252d657`.

For Docker Compose outside SoloHost, run the following command from the project folder. It starts the counter in practice-only mode. Replace `off` with `on` to allow read-only Mainnet requests. Keep the port and volume mapping in the supplied file.

```sh
MAINNET_ENABLED=off docker compose -f solohost/docker-compose.yml up -d
```

[Counter](docs/01-Counter.jpg) · [Duplicate](docs/02-Duplicate.jpg) · [Shift report](docs/04-Shift-report.jpg) · [Public ledger sample](docs/05-Mainnet-check.jpg) · [Phone layout](docs/07-Mobile.jpg)

See the [app license](LICENSE), [runtime and typeface notices](notices/) and [installation template license](solohost/LICENSE).
