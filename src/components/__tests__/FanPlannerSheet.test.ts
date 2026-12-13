import { describe, expect, it } from 'vitest';
import {
  appendCrewScopedMessage,
  deriveAssistantReplyActions,
  extractRecentTranscriptForTurn,
  renderFormattedChatText,
  WELCOME_CHAT_MESSAGE,
  type ChatMessage,
} from '@/components/FanPlannerSheet';
import { computeQueueRerouteAlerts } from '@/components/FanQuickNotificationsAndPasses';
import { runDeterministicFallbackPlanner } from '@/core/agent/geminiFestivalAgent';
import { createDefaultLiveFestivalState } from '@/core/domain/seed';
import { InMemoryCasFestivalRepository } from '@/core/repository/festivalRepository';

describe('FanPlannerSheet per-crew history isolation & 1-tap reply actions', () => {
  it('scopes chat message history strictly per crewId without leaking bubbles across crew switches', () => {
    let history: Record<string, ChatMessage[]> = {};

    history = appendCrewScopedMessage(history, 'crew_alpha', {
      id: 'u_1',
      role: 'user',
      text: 'Suntem 4 la Side Stage',
    });
    history = appendCrewScopedMessage(history, 'crew_alpha', {
      id: 'a_1',
      role: 'assistant',
      text: 'V-am trecut pe așteptare la Video Booth!',
    });

    // Switching to crew_beta has no entry yet (falls back cleanly to WELCOME_CHAT_MESSAGE) and adding a message starts fresh
    expect(history.crew_beta).toBeUndefined();
    history = appendCrewScopedMessage(history, 'crew_beta', {
      id: 'u_2',
      role: 'user',
      text: 'Vrem Taco Cartel',
    });

    expect(history.crew_alpha.map((m) => m.id)).toEqual([
      WELCOME_CHAT_MESSAGE.id,
      'u_1',
      'a_1',
    ]);
    expect(history.crew_beta.map((m) => m.id)).toEqual([
      WELCOME_CHAT_MESSAGE.id,
      'u_2',
    ]);
  });

  it('attaches 1-tap map and pass/standby actions when a turn books a slot, joins standby, or creates a queue route', async () => {
    const initial = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145,
    });
    const repo = new InMemoryCasFestivalRepository({ initialState: initial });

    // 1. Standby turn -> VIEW_MAP + OPEN_PASSES ('Vezi așteptarea')
    const standbyTurn = await runDeterministicFallbackPlanner({
      repository: repo,
      crewId: 'crew_ui_stb',
      message:
        'Suntem 4 la Side Stage până la 19:30, vrem Video Booth și apoi Travis Wave pe Main Stage cu 15 min înainte.',
      nowMs: 1_000_100,
    });
    const standbyActions = deriveAssistantReplyActions(
      standbyTurn,
      'crew_ui_stb',
    );
    expect(standbyActions.map((a) => a.kind)).toEqual([
      'VIEW_MAP',
      'OPEN_PASSES',
    ]);
    expect(standbyActions[1]?.label).toBe('Vezi așteptarea');

    // 2. Direct queue route turn -> VIEW_MAP + OPEN_PASSES ('Deschide biletul')
    const queueTurn = await runDeterministicFallbackPlanner({
      repository: repo,
      crewId: 'crew_ui_queue',
      message: 'Vrem mâncare rapidă și toaletă acum.',
      nowMs: 1_000_200,
    });
    const queueActions = deriveAssistantReplyActions(
      queueTurn,
      'crew_ui_queue',
    );
    expect(queueActions.map((a) => a.kind)).toEqual([
      'VIEW_MAP',
      'OPEN_PASSES',
    ]);
    expect(queueActions[0]?.directives.activeTab).toBe('map');
    expect(queueActions[1]?.label).toBe('Deschide biletul');
    expect(queueActions[1]?.directives.openPassesDrawer).toBe(true);

    // 3. Open advisory question without route/pass booking -> no redundant buttons
    const infoTurn = await runDeterministicFallbackPlanner({
      repository: repo,
      crewId: 'crew_ui_info',
      message: 'Suntem 5 prieteni — ce activitate putem rezerva toți împreună?',
      nowMs: 1_000_300,
    });
    const infoActions = deriveAssistantReplyActions(infoTurn, 'crew_ui_info');
    expect(infoActions).toEqual([]);

    // 4. Explicit schedule tab directive -> VIEW_SCHEDULE ('Vezi programul'), not false VIEW_MAP
    const scheduleActions = deriveAssistantReplyActions(
      {
        toolCallsExecuted: [
          {
            name: 'focus_map_route',
            args: { activeTab: 'schedule' },
            ok: true,
            summary: 'Program deschis.',
          },
        ],
        uiDirectives: { activeTab: 'schedule' },
        snapshot: infoTurn.snapshot,
      },
      'crew_ui_info',
    );
    expect(scheduleActions).toEqual([
      {
        kind: 'VIEW_SCHEDULE',
        label: 'Vezi programul',
        directives: { activeTab: 'schedule' },
      },
    ]);
  });

  it('surfaces 1-tap queue reroute Agree/Refuse alerts when an active queue stop spikes in wait time', async () => {
    const initial = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145,
    });
    const repo = new InMemoryCasFestivalRepository({ initialState: initial });

    await repo.executeCommand(
      {
        type: 'UPSERT_CREW',
        crewId: 'crew_reroute_sheet',
        groupSize: 4,
        originAnchorId: 'PLAZA_CENTRAL',
      },
      1_000_050,
    );

    const created = await repo.executeCommand(
      {
        type: 'CREATE_FLOW_PASS',
        crewId: 'crew_reroute_sheet',
        stopVenueIds: ['smash-burger-lab'],
        originAnchorId: 'PLAZA_CENTRAL',
      },
      1_000_100,
    );
    expect(created.ok).toBe(true);

    // Spike physical queue at Smash Burger Lab so Taco Cartel saves > 5 minutes
    const spiked = await repo.executeCommand(
      {
        type: 'PATCH_VENUE',
        venueId: 'smash-burger-lab',
        patch: { physicalQueue: 28 },
      },
      1_000_200,
    );
    expect(spiked.ok).toBe(true);

    const activePasses = Object.values(spiked.snapshot.flowPasses).filter(
      (fp) => fp.crewId === 'crew_reroute_sheet' && fp.status === 'ACTIVE',
    );
    const alerts = computeQueueRerouteAlerts(
      activePasses,
      spiked.snapshot.venues,
    );
    expect(alerts.length).toBeGreaterThan(0);
    expect(alerts[0]?.oldVenue.id).toBe('smash-burger-lab');
    expect(alerts[0]?.newVenue.id).toBe('taco-cartel');
    expect(alerts[0]?.minutesSaved).toBeGreaterThan(5);
  });

  it('formats inline **bold**, *italic*, nested `code`, and markdown bullet lines cleanly without leaving raw delimiters in chat bubbles', () => {
    expect(renderFormattedChatText('Salutare la NIBIRU!')).toBe(
      'Salutare la NIBIRU!',
    );
    const rich = renderFormattedChatText(
      'Opriți la **Taco Cartel** cu codul `SR-QUE-1234`.',
    );
    expect(Array.isArray(rich)).toBe(true);
    expect((rich as unknown[]).length).toBe(5);

    // Bullet list items and nested `code` inside **bold**
    const bulletWithNested = renderFormattedChatText(
      '* **VR Laser Arena (`SR-EXP-7788`)** — max 6 pers.\n- *Nibiru Giant Wheel*',
    );
    expect(Array.isArray(bulletWithNested)).toBe(true);
    const firstChunk = (bulletWithNested as unknown[])[0];
    expect(firstChunk).toBe('• ');

    // Markdown ### headings and --- dividers emitted by Gemini 4 Hydrogen
    const headingAndRule = renderFormattedChatText(
      '### Programul concertelor\n---\n1. **RAVEN 808**',
    );
    expect(Array.isArray(headingAndRule)).toBe(true);
    const flatStrings = (headingAndRule as unknown[]).filter(
      (x): x is string => typeof x === 'string',
    );
    expect(flatStrings.some((s) => s.includes('###') || s.includes('---'))).toBe(
      false,
    );
  });

  it('extracts crew-scoped recent transcript turns excluding welcome and error messages for /api/agent fallback', () => {
    let history: Record<string, ChatMessage[]> = {};
    history = appendCrewScopedMessage(history, 'crew_mem', {
      id: 'u_1',
      role: 'user',
      text: 'Suntem 3 inși, vrem 3 concerte random recomandate de tine',
    });
    history = appendCrewScopedMessage(history, 'crew_mem', {
      id: 'err_1',
      role: 'assistant',
      text: 'Conexiune întreruptă temporar',
    });
    history = appendCrewScopedMessage(history, 'crew_mem', {
      id: 'a_1',
      role: 'assistant',
      text: 'Vă recomand RAVEN 808 la Side Stage, TRAVIS WAVE la Main Stage și SAINT JADE la Main Stage!',
    });

    const transcript = extractRecentTranscriptForTurn(history, 'crew_mem');
    expect(transcript).toEqual([
      {
        role: 'user',
        text: 'Suntem 3 inși, vrem 3 concerte random recomandate de tine',
      },
      {
        role: 'assistant',
        text: 'Vă recomand RAVEN 808 la Side Stage, TRAVIS WAVE la Main Stage și SAINT JADE la Main Stage!',
      },
    ]);
    expect(extractRecentTranscriptForTurn(history, 'other_crew')).toEqual([]);
  });
});
