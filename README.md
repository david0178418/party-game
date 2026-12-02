# Guess the Number

One Android phone hosts the room, plays as a contestant, and casts a public board to the TV. Each player sees their own guesses and higher/lower hints on their phone.

[Play on GitHub Pages](https://david0178418.github.io/party-game/)

## Play

1. Connect the Android host phone and Cast display to the same Wi-Fi. Open the game in Chrome, enter your name, and tap **Host and play**.
2. Tap **Cast public board** and choose the TV. The TV shows the room code. Other players open the same link, enter their names and the code, and tap **Join room**.
3. Tap **Start round** on the host phone. Everyone, including the host, guesses a whole number from 1 to 100. The TV shows who guessed, the total guesses, and who won.
4. Tap **New round** to play again. Keep the host tab open while playing. Leaving the host room ends the game for everyone.

## Develop and publish

GitHub Pages serves the HTML, CSS, and JavaScript directly from the root of `master`. Push changes to that branch to publish. There is no dependency installation or build step.

- `index.html` and `app.js` run the host and player controls. The host phone owns the round and the secret number.
- `js/` contains the game rules and peer sessions. The bundled PeerJS client uses its public signaling service to introduce players and Google STUN for connection discovery. Game messages travel directly between the browsers over WebRTC. Players are intended to share a network.
- `board.js` selects the public fields. `cast-output.js` uses the Google Cast Web Sender SDK and the published DashCast receiver to open `display.html` on the TV. Each board update travels in the display URL fragment.

PeerJS 1.5.4 is bundled under its [MIT license](vendor/PEERJS.LICENSE). The receiver is [madmod/dashcast](https://github.com/madmod/dashcast).
