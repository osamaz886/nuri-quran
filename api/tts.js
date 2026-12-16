export default async function handler(req, res) {
  const raw = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!raw || raw.length > 32) {
    res.status(400).send('Invalid query');
    return;
  }
  try {
    const url = new URL('https://translate.google.com/translate_tts');
    url.searchParams.set('ie', 'UTF-8');
    url.searchParams.set('tl', 'ar');
    url.searchParams.set('client', 'tw-ob');
    url.searchParams.set('q', raw);
    const upstream = await fetch(url.toString(), {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
    });
    if (!upstream.ok) {
      res.status(502).send('TTS upstream failed');
      return;
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    if (!buf.length) {
      res.status(502).send('Empty audio');
      return;
    }
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=604800');
    res.send(buf);
  } catch {
    res.status(502).send('TTS error');
  }
}
