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

## Develop and publish

Use Bun 1.3.14, pinned in `package.json` and CI.

```sh
bun install --frozen-lockfile
bun run dev    # http://localhost:3000/ and /display.html
bun run check  # Strict TypeScript, Bun tests, and a production build in dist/
```

GitHub Actions checks pull requests and publishes `dist/` on pushes to `master`. To set up publishing in another copy of this repository, select **GitHub Actions** as the source under **Settings → Pages**. The deployed site is static and does not run a Bun server.

- `index.html` and `app.ts` run the host and player controls and the shared-screen board. The device that creates the room owns the round and the secret number.
- `js/` contains the rules and typed peer sessions. PeerJS uses its public signaling service to introduce players and Google STUN for connection discovery. Game messages travel directly between browsers over WebRTC. Players are intended to share a network.
- `board.ts` selects the public fields. `cast-output.ts` uses the Google Cast Web Sender SDK and [DashCast](https://github.com/madmod/dashcast) to open `display.html` on the TV. Updates travel in the display URL fragment. Verify physical casting with the published HTTPS URL and the Android phone and TV.

PeerJS 1.5.4 is bundled under its [MIT license](vendor/PEERJS.LICENSE). The build includes third-party license notices in `dist/THIRD-PARTY-NOTICES.txt`.
