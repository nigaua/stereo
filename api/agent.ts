import { previewTurn } from '../src/core/agent/preview.js';
import {
  resolveGeminiApiKey,
  runFestivalAgentTurn,
  sanitizeTranscriptTurns,
} from '../src/core/agent/geminiFestivalAgent.js';
import { getServerFestivalRepository } from './festival.js';

export const maxDuration = 60;

function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export async function POST(request: Request): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    const raw = (await request.text()).trim();
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return jsonResponse(400, { error: 'Payload JSON invalid.' });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse(400, { error: 'Payload JSON invalid.' });
  }

  const crewId =
    typeof body.crewId === 'string' && body.crewId.trim()
      ? body.crewId.trim()
      : '';
  const message =
    typeof body.message === 'string' ? body.message.trim() : '';

  if (!crewId) {
    return jsonResponse(400, { error: 'Lipsește `crewId`.' });
  }

  try {
    const repository = getServerFestivalRepository();
    if(body.mode==='preview'){
      const preview=await previewTurn(repository,crewId,body);
      return jsonResponse(200,preview);
    }
    const turn = await runFestivalAgentTurn({
      repository,
      crewId,
      message,
      recentMessages: sanitizeTranscriptTurns(body.recentMessages),
      nowMs: Date.now(),
    });

    return jsonResponse(200, {
      ...turn,
      snapshot: {
        ...turn.snapshot,
        opsConfig: {
          ...turn.snapshot.opsConfig,
          geminiConfigured: Boolean(resolveGeminiApiKey()),
        },
      },
    });
  } catch (error) {
    console.error('[api/agent] POST failed:', error);
    return jsonResponse(500, {
      error: 'Planificatorul AI nu a putut răspunde momentan.',
    });
  }
}
