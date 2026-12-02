# Guess the Number

Play on your own devices with a public board on a shared screen or cast to a TV. Each player sees their own guesses and higher/lower hints on their device.

[Play on GitHub Pages](https://david0178418.github.io/party-game/)

## Host on a shared screen

1. Open the game on a laptop, TV browser, or another device everyone can see. Choose **Host on a shared screen**. There is no need to enter a name on this device.
2. Each player opens the game on their own device and joins with the displayed room code. The first player to join gets **Start round** and **New round** on their device. If they leave, those controls pass to the next player in join order.
3. Keep the shared-screen tab open. It shows the roster, public guess activity, and winner, and needs no input between rounds. Closing the tab or choosing **End room** ends the room for everyone.

## Host and play with Cast

1. Connect the Android host phone and Cast display to the same Wi-Fi. Open the game in Chrome, enter your name, and tap **Host and play**.
2. Tap **Cast public board** and choose the TV. The TV shows the room code. Other players open the same link, enter their names and the code, and tap **Join room**.
3. Tap **Start round** on the host phone. Everyone, including the host, guesses a whole number from 1 to 100. The TV shows who guessed, the total guesses, and who won.
4. Tap **New round** to play again. Keep the host tab open while playing. Leaving the host room ends the game for everyone.

## Benchmark player latency

Open **Latency debug** on the device hosting the room, in either host mode. Each connected remote player gets a row. **Ping RTT** updates about every two seconds and measures a round trip over the game’s WebRTC data channel. **Guess** and **Start round** measure from the player’s form submission or button press until their game UI has been updated. These include game processing but do not measure screen paint or Cast delay.

Use the game normally to collect interaction samples. Each action shows the latest reading, the 95th percentile, and the sample count over up to 30 completed actions. Ping uses the last 30 probes and counts probes without a reply within four seconds separately from its percentile. Closing the panel stops probes and clears the readings. The local host is not a remote client, and the Cast board does not receive debug data.

## Develop and publish

Use Bun 1.3.14, pinned in `package.json` and CI.

```sh
bun install --frozen-lockfile
bun run dev    # http://localhost:3000/ and /display.html
bun run check  # Strict TypeScript, Bun tests, and a production build in dist/
```

GitHub Actions checks pull requests and publishes `dist/` on pushes to `master`. To set up publishing in another copy of this repository, select **GitHub Actions** as the source under **Settings → Pages**. The deployed site is static and does not run a Bun server.

- `index.html` and `app.ts` run the host and player controls and the shared-screen board. The device that creates the room owns the round and the secret number.
- `js/` contains the rules and typed peer sessions. PeerJS introduces players through its public signaling service. Cloudflare's public STUN helps browsers find a direct WebRTC connection, including across networks. With TURN enabled, browsers can also relay game traffic through Cloudflare when a direct connection fails.
- `board.ts` selects the public fields. `cast-output.ts` uses the Google Cast Web Sender SDK and [DashCast](https://github.com/madmod/dashcast) to open `display.html` on the TV. Updates travel in the display URL fragment. Verify physical casting with the published HTTPS URL and the Android phone and TV.

PeerJS 1.5.4 is bundled under its [MIT license](vendor/PEERJS.LICENSE). The build includes third-party license notices in `dist/THIRD-PARTY-NOTICES.txt`.

## Enable Cloudflare TURN

STUN works without an account or GitHub configuration. To enable the optional relay for the GitHub Pages game, register your account's `workers.dev` subdomain, create a Cloudflare Realtime TURN key, and create a separate API token scoped to that account for deploying Workers. The **Edit Cloudflare Workers** token template covers deployment. [Workers subdomain](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/) · [Create a TURN key](https://developers.cloudflare.com/realtime/turn/generate-credentials/) · [Create a deployment token](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)

Under **GitHub → Settings → Secrets and variables → Actions**, add these repository settings. Set the TURN key ID last to enable deployment.

| Kind | Name | Value |
| --- | --- | --- |
| Variable | `CLOUDFLARE_ACCOUNT_ID` | Account that will host the Worker |
| Secret | `CLOUDFLARE_API_TOKEN` | Workers deployment token |
| Secret | `CLOUDFLARE_TURN_KEY_API_TOKEN` | API token issued with the Realtime TURN key |
| Variable | `CLOUDFLARE_TURN_KEY_ID` | Realtime TURN key ID |

Run **Actions → Check and deploy → Run workflow** on `master`, or wait for the next push to `master`. Changing a GitHub setting alone does not start a deployment. The workflow deploys the `party-game-turn` Worker, verifies it can issue credentials for the GitHub Pages origin, then builds the site with its public URL. Pull requests and unconfigured deployments need no Cloudflare credentials.

Hosting or joining requests fresh relay credentials valid for 24 hours. If the Worker is unavailable, the game still tries a direct connection. Open a new room for sessions lasting beyond the credential lifetime.

The game allows anonymous players. The Worker checks the browser's origin and limits issuance to 60 requests per minute per client IP at each Cloudflare location. A nonbrowser client can supply the same origin, and an issued credential can consume relay bandwidth until it expires. To turn off issuance, revoke the TURN key in Cloudflare, then clear `CLOUDFLARE_TURN_KEY_ID` in GitHub and run the workflow to return Pages to STUN-only mode.

To verify the live relay, join from another network, play a round, and inspect the selected candidate pair in `chrome://webrtc-internals`. A local or remote candidate of type `relay` confirms the round used TURN. A direct pair is expected when the browsers can reach each other.
