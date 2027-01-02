/* One open of the app puts one more on a tally. The phone's message is empty. Like any web request it arrives with an
   internet address and a browser name: the name is looked at once, to skip robots, and neither is saved or passed on.
   The tally is this project's Vercel Web Analytics. It hears only from this server, so every entry looks the same:
   a time, the home page, and the server's own location. */
const HOME = 'https://endless-chess-puzzles.vercel.app/';
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).end();
  if (!/bot|crawl|spider|headless|claude/i.test(req.headers['user-agent'] || '')) try {
    await fetch(HOME + '_vercel/insights/view', { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'open-counter/1.0' }, body: JSON.stringify({ o: HOME, sv: '0.1.3' }) });
  } catch (e) {}
  res.status(204).end();
};
