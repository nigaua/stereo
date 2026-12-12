interface ParseRequest {
  prompt?: string;
  zones?: Array<{ id: string; name: string; shortName: string }>;
  shows?: Array<{ id: string; artist: string; stageZoneId: string; startHHMM: string; endHHMM: string }>;
  venues?: Array<{ id: string; name: string; category: string }>;
}

interface VercelRequestLike {
  method?: string;
  body?: ParseRequest | string;
}

interface VercelResponseLike {
  status: (code: number) => VercelResponseLike;
  json: (payload: unknown) => void;
}

export default async function handler(req: VercelRequestLike, res: VercelResponseLike) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const parsedBody: ParseRequest =
    typeof req.body === 'string'
      ? (JSON.parse(req.body || '{}') as ParseRequest)
      : (req.body ?? {});

  const prompt = (parsedBody.prompt ?? '').trim();
  if (!prompt) {
    res.status(400).json({ error: 'Missing prompt' });
    return;
  }

  const gatewayToken =
    process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN;
  const geminiKey = process.env.GEMINI_API_KEY;

  const systemInstruction = `You extract structured festival itinerary parameters from a Romanian or English fan request.
Available zones: ${JSON.stringify(parsedBody.zones ?? [])}
Available concerts/shows: ${JSON.stringify(parsedBody.shows ?? [])}
Available venues: ${JSON.stringify(parsedBody.venues ?? [])}

Return ONLY valid JSON matching:
{
  "groupSize": number | null,
  "currentZoneId": string | null,
  "stayUntilShowEnd": boolean | null,
  "freeFromHHMM": "HH:MM" | null,
  "nextShowId": string | null,
  "arrivalBufferMinutes": number | null,
  "preferredCategory": "all" | "booth" | "restaurant" | "attraction" | null,
  "specificVenueId": string | null,
  "flexibleForEarlierMove": boolean | null,
  "extractedSummary": "short Romanian summary of what was understood"
}`;

  try {
    if (gatewayToken) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4500);

      const response = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${gatewayToken}`,
        },
        body: JSON.stringify({
          model: 'google/gemini-2.5-flash',
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: prompt },
          ],
        }),
        signal: controller.signal,
      });

      clearTimeout(timeout);

      if (response.ok) {
        const data = (await response.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = data.choices?.[0]?.message?.content;
        if (content) {
          res.status(200).json({
            ok: true,
            source: 'ai',
            intent: JSON.parse(content),
          });
          return;
        }
      }
    } else if (geminiKey) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4500);

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json',
            },
            contents: [
              {
                role: 'user',
                parts: [{ text: `${systemInstruction}\n\nFan request: ${prompt}` }],
              },
            ],
          }),
          signal: controller.signal,
        },
      );

      clearTimeout(timeout);

      if (response.ok) {
        const data = (await response.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          res.status(200).json({
            ok: true,
            source: 'ai',
            intent: JSON.parse(text),
          });
          return;
        }
      }
    }
  } catch {
    // Graceful fallback handled by client deterministic parser
  }

  res.status(200).json({
    ok: false,
    source: 'fallback',
    reason: 'Using deterministic local Romanian parser',
  });
}
