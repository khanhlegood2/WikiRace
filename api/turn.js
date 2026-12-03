// Vercel serverless function: short-lived TURN credentials for Game9KWikiRace.
//
// The browser never sees the Metered API key. If METERED_API_KEY is not set, this answers [] and
// the game connects directly, exactly as it did before any relay was configured.
//
//   Vercel → Project → Settings → Environment Variables → METERED_API_KEY
//   (free at https://www.metered.ca/tools/openrelay/)
module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  const key = process.env.METERED_API_KEY;
  const app = process.env.METERED_APP || 'game9kwikirace';
  if (!key) return res.status(200).json([]);
  try {
    const upstream = await fetch(
      `https://${app}.metered.live/api/v1/turn/credentials?apiKey=${encodeURIComponent(key)}`
    );
    if (!upstream.ok) throw new Error(`Metered answered ${upstream.status}`);
    const list = await upstream.json();
    // Hand the browser only the fields WebRTC understands.
    const servers = (Array.isArray(list) ? list : [])
      .map(s => ({ urls: s.urls || s.url, username: s.username, credential: s.credential }))
      .filter(s => s.urls);
    return res.status(200).json(servers);
  } catch (err) {
    // Never break the game because the relay is unreachable: an empty list means "direct only".
    console.warn('TURN credentials unavailable:', err && err.message);
    return res.status(200).json([]);
  }
};
