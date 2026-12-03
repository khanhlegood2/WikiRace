// Game9KWikiRace relay settings.
//
// Data channels connect directly peer-to-peer on ordinary networks, and the game runs fine with
// nothing here at all. A TURN relay is what gets two players past a strict company firewall or
// carrier NAT, so this file is where it gets configured; delete it and the game still works.
//
// Two shapes are understood (see loadRelay() in app.js):
//   turnCredentialsUrl: '/api/turn'  — a URL that answers with an ICE server array, e.g.
//                                      [{ urls: 'turn:turn.example.org:3478', username: '…', credential: '…' }]
//   load: async () => [ …ICE servers… ] — any function doing the same in the page.
//
// On Vercel, /api/turn does the first: it trades the METERED_API_KEY environment variable (the
// free Metered Open Relay is what Photomates uses) for short-lived credentials. Without the
// variable the endpoint answers [] and everyone connects directly, exactly as before.
window.GAME9K_RELAY = {
  turnCredentialsUrl: '/api/turn',
};
