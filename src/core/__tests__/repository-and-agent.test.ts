import type { Redis } from '@upstash/redis';
import { describe, expect, it } from 'vitest';
import { executeAgentTool, matchArtistSet } from '../agent/agentTools.js';
import {
  buildCompactContextHeader,
  classifyUpstreamGeminiError,
  clearInProcessModelCooldownsOnlyForTests,
  GEMINI_GENERATION_CONFIG,
  GEMINI_LIVE_MODELS,
  GEMINI_MODEL_ID,
  isEnglishPrompt,
  isLiveGeminiNetworkAllowed,
  resetGeminiModelCooldownsForTests,
  runDeterministicFallbackPlanner,
  runFestivalAgentTurn,
  type GeminiInteractionCreateRequest,
  type InteractionsCreateLike,
} from '../agent/geminiFestivalAgent.js';
import { createDefaultLiveFestivalState } from '../domain/seed.js';
import {
  InMemoryCasFestivalRepository,
  UpstashCasFestivalRepository,
} from '../repository/festivalRepository.js';

describe('Optimistic CAS Concurrency & Agent Tool Loop', () => {
  it('retries cleanly on concurrent version contention without losing either mutation', async () => {
    const initial = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145,
    });
    const repo = new InMemoryCasFestivalRepository({ initialState: initial });

    let injectedCompetingWrite = false;
    repo.setBeforeCasHook(async (attempt, cmd) => {
      if (attempt === 0 && cmd.type === 'UPSERT_CREW' && !injectedCompetingWrite) {
        injectedCompetingWrite = true;
        // Inject a competing command right before attempt 0 tries to CAS-commit!
        repo.setBeforeCasHook(undefined);
        await repo.executeCommand(
          {
            type: 'PATCH_VENUE',
            venueId: 'taco-cartel',
            patch: { physicalQueue: 9 },
          },
          1_000_050,
        );
      }
    });

    const res = await repo.executeCommand(
      {
        type: 'UPSERT_CREW',
        crewId: 'crew_cas_winner',
        name: 'Grup CAS',
        groupSize: 3,
      },
      1_000_100,
    );

    expect(injectedCompetingWrite).toBe(true);
    expect(res.ok).toBe(true);
    const snap = await repo.getSnapshot(1_000_200);
    // Both mutations must survive atomically!
    expect(snap.crews.crew_cas_winner?.groupSize).toBe(3);
    expect(
      snap.venues.find((v) => v.id === 'taco-cartel')?.physicalQueue,
    ).toBe(9);
  });

  it('orchestrates Romanian natural-language planning, standby enrollment, swap acceptance, and group-capacity guidance end-to-end', async () => {
    const initial = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145,
    });
    const repo = new InMemoryCasFestivalRepository({ initialState: initial });

    // Turn 1: Natural Romanian request matching the Hackstage scenario
    const turn1 = await runDeterministicFallbackPlanner({
      repository: repo,
      crewId: 'crew_nl_ro',
      message:
        'Suntem 4 prieteni la Side Stage până la 19:30, vrem Video Booth și apoi mergem la Travis Wave pe Main Stage cu 15 minute înainte.',
      nowMs: 1_000_100,
    });

    expect(turn1.fallbackUsed).toBe(true);
    expect(turn1.snapshot.crews.crew_nl_ro.groupSize).toBe(4);
    expect(turn1.snapshot.crews.crew_nl_ro.boundOriginSetId).toBe(
      'nova-k-bassline',
    );
    expect(turn1.snapshot.crews.crew_nl_ro.targetNextSetId).toBe('travis-wave');
    expect(
      Object.values(turn1.snapshot.standbyRequests).some(
        (r) =>
          r.crewId === 'crew_nl_ro' && r.equivalenceGroup === 'video-booth',
      ),
    ).toBe(true);

    // Staff frees West 19:20; ambient Crew Plaza auto-responds at +5s
    await repo.executeCommand(
      {
        type: 'CANCEL_BOOKING',
        bookingId: 'bk_seed_west_1920',
        asStaff: true,
      },
      1_001_000,
    );
    await repo.getSnapshot(1_006_000);

    // Turn 2: Fan replies simply "Accept"
    const turn2 = await runDeterministicFallbackPlanner({
      repository: repo,
      crewId: 'crew_nl_ro',
      message: 'Accept',
      nowMs: 1_006_500,
    });

    const confirmed = Object.values(turn2.snapshot.bookings).find(
      (b) => b.crewId === 'crew_nl_ro' && b.status === 'CONFIRMED',
    );
    expect(confirmed).toBeDefined();
    expect(confirmed?.venueId).toBe('music-video-booth-east');

    // Turn 3: 5-person crew requesting 4-seat Video Booth gets clear group-atomicity answer + larger venue suggestion
    const turn3 = await runDeterministicFallbackPlanner({
      repository: repo,
      crewId: 'crew_five_nl',
      message: 'Suntem 5 persoane și vrem la Video Booth acum.',
      nowMs: 1_007_000,
    });
    expect(turn3.replyText).toContain('5');
    expect(turn3.replyText).toContain('VR Laser Arena');
  });

  it('executes the stateful multi-turn Gemini 4 Hydrogen Interactions API function_call -> function_result loop with thinking_level=high and persists previous_interaction_id', async () => {
    expect(GEMINI_MODEL_ID).toBe('gemini-4-hydrogen');
    expect(GEMINI_LIVE_MODELS).toEqual([
      'gemini-4-hydrogen',
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
    ]);
    expect(GEMINI_GENERATION_CONFIG.thinking_level).toBe('high');

    const initial = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145,
    });
    const repo = new InMemoryCasFestivalRepository({ initialState: initial });

    const callsSeen: GeminiInteractionCreateRequest[] = [];
    const fakeGeminiInteractions: InteractionsCreateLike = {
      async create(params) {
        callsSeen.push(params);
        expect(params.generation_config?.thinking_level).toBe('high');
        if (callsSeen.length === 1) {
          expect(params.model).toBe(GEMINI_MODEL_ID);
          return {
            id: 'int_turn1_call',
            status: 'requires_action',
            output_text: null,
            steps: [
              {
                type: 'function_call',
                id: 'fc_1',
                name: 'update_crew_plan',
                arguments: {
                  groupSize: 3,
                  originZoneQuery: 'Plaza Central',
                  mustSeeArtistQueries: ['LUNA NOIR'],
                  bufferMinutes: 15,
                },
              },
              {
                type: 'function_call',
                id: 'fc_2',
                name: 'book_session_or_join_standby',
                arguments: {
                  experienceQuery: 'giant-wheel',
                },
              },
            ],
          };
        }
        // Round 2: receives function_result payload with previous_interaction_id
        expect(params.previous_interaction_id).toBe('int_turn1_call');
        expect(Array.isArray(params.input)).toBe(true);
        return {
          id: 'int_turn1_final',
          status: 'completed',
          output_text:
            'Gata! V-am rezervat 3 locuri la Nibiru Giant Wheel și ajungeți la timp la Luna Noir.',
          steps: [],
        };
      },
    };

    const res = await runFestivalAgentTurn({
      repository: repo,
      crewId: 'crew_gemini_loop',
      message: 'Suntem 3 în Plaza, vrem la Roată înainte de Luna Noir.',
      nowMs: 1_000_500,
      interactionsClientOverride: fakeGeminiInteractions,
    });

    expect(res.fallbackUsed).toBe(false);
    expect(res.modelUsed).toBe('gemini-4-hydrogen');
    expect(res.interactionId).toBe('int_turn1_final');
    expect(res.toolCallsExecuted).toHaveLength(2);
    expect(res.snapshot.crews.crew_gemini_loop.geminiInteractionId).toBe(
      'int_turn1_final',
    );
    expect(
      Object.values(res.snapshot.bookings).some(
        (b) =>
          b.crewId === 'crew_gemini_loop' &&
          b.venueId === 'nibiru-giant-wheel' &&
          b.status === 'CONFIRMED',
      ),
    ).toBe(true);
  });

  it('computes create_queue_route departure time, stage origin, and usableBudgetMinutes from boundOriginSetId and preceding mustSeeSetIds (including live stage delays)', async () => {
    const initial = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145, // 19:05
    });
    const repo = new InMemoryCasFestivalRepository({ initialState: initial });

    // 1. Crew with drifted originAnchorId ('ENTRY_QR') but boundOriginSetId = 'nova-k-bassline' (Side Stage, ends 19:30 = 1170)
    //    and targetNextSetId = 'travis-wave' (Main Stage, starts 20:30 = 1230), bufferMinutes = 15 (targetArrivalMin = 1215)
    await repo.executeCommand(
      {
        type: 'UPSERT_CREW',
        crewId: 'crew_bound_queue',
        groupSize: 4,
        originAnchorId: 'ENTRY_QR',
        boundOriginSetId: 'nova-k-bassline',
        mustSeeSetIds: ['nova-k-bassline', 'travis-wave'],
        targetNextSetId: 'travis-wave',
        bufferMinutes: 15,
      },
      1_000_100,
    );

    const route1 = await executeAgentTool({
      repository: repo,
      crewId: 'crew_bound_queue',
      toolName: 'create_queue_route',
      args: { stopQueries: ['food', 'toilet'] },
      uiDirectives: {},
      nowMs: 1_000_200,
    });

    expect(route1.ok).toBe(true);
    expect(route1.payload.originAnchorId).toBe('Side Stage');
    expect(route1.payload.departMin).toBe(1170); // 19:30, NOT 19:05 (1145)
    expect(route1.payload.targetArrivalMin).toBe(1215); // 20:15
    expect(route1.payload.usableBudgetMinutes).toBe(45); // 1215 - 1170 = 45m, NOT 70m!

    const createdFp1 = route1.payload.flowPass as {
      originAnchorId: string;
      nextStage: string | null;
      usableBudgetMinutes: number | null;
    };
    expect(createdFp1.originAnchorId).toBe('Side Stage');
    expect(createdFp1.nextStage).toBe('Main Stage');
    expect(createdFp1.usableBudgetMinutes).toBe(45);

    // 2. Side Stage gets +15m live delay -> NOVA K finishes at 19:45 (1185) -> usableBudgetMinutes shrinks to 30m
    await repo.executeCommand(
      {
        type: 'SET_STAGE_OVERRIDE',
        kind: 'STAGE_DELAY',
        stage: 'Side Stage',
        delayMinutes: 15,
      },
      1_000_300,
    );

    const routeDelayed = await executeAgentTool({
      repository: repo,
      crewId: 'crew_bound_queue',
      toolName: 'create_queue_route',
      args: { stopQueries: ['taco-cartel'] },
      uiDirectives: {},
      nowMs: 1_000_400,
    });
    expect(routeDelayed.ok).toBe(true);
    expect(routeDelayed.payload.departMin).toBe(1185);
    expect(routeDelayed.payload.usableBudgetMinutes).toBe(30);

    // 3. Crew who selected NOVA K + TRAVIS WAVE on Lineup tab (boundOriginSetId = null, originAnchorId = 'ENTRY_QR')
    await repo.executeCommand(
      {
        type: 'SET_STAGE_OVERRIDE',
        kind: 'CLEAR_ALL',
      },
      1_000_450,
    );
    await repo.executeCommand(
      {
        type: 'UPSERT_CREW',
        crewId: 'crew_lineup_only',
        groupSize: 2,
        originAnchorId: 'ENTRY_QR',
        boundOriginSetId: null,
        mustSeeSetIds: ['nova-k-bassline', 'travis-wave'],
        targetNextSetId: null,
        bufferMinutes: 15,
      },
      1_000_500,
    );

    const routeLineupOnly = await executeAgentTool({
      repository: repo,
      crewId: 'crew_lineup_only',
      toolName: 'create_queue_route',
      args: { stopQueries: ['food'] },
      uiDirectives: {},
      nowMs: 1_000_600,
    });
    expect(routeLineupOnly.ok).toBe(true);
    expect(routeLineupOnly.payload.originAnchorId).toBe('Side Stage');
    expect(routeLineupOnly.payload.departMin).toBe(1170);
    expect(routeLineupOnly.payload.usableBudgetMinutes).toBe(45);
  });

  it('preserves mustSeeSetIds and earliest upcoming targetNextSetId across multi-turn update_crew_plan calls unless replaceMustSeeArtists is true', async () => {
    const initial = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145, // 19:05
    });
    const repo = new InMemoryCasFestivalRepository({ initialState: initial });

    // Turn 1: Stay at NOVA K (18:30-19:30), protect TRAVIS WAVE (20:30)
    const t1 = await executeAgentTool({
      repository: repo,
      crewId: 'crew_preserve_sets',
      toolName: 'update_crew_plan',
      args: {
        groupSize: 4,
        stayUntilArtistOrTimeQuery: 'NOVA K',
        mustSeeArtistQueries: ['TRAVIS WAVE'],
        bufferMinutes: 15,
      },
      uiDirectives: {},
      nowMs: 1_000_100,
    });
    expect(t1.ok).toBe(true);
    expect(t1.snapshot.crews.crew_preserve_sets.mustSeeSetIds).toEqual(
      expect.arrayContaining(['nova-k-bassline', 'travis-wave']),
    );
    expect(t1.snapshot.crews.crew_preserve_sets.targetNextSetId).toBe(
      'travis-wave',
    );

    // Turn 2: Add LUNA NOIR (21:00 Pulse Stage) via natural-language fallback planner AND grab food
    const t2 = await runDeterministicFallbackPlanner({
      repository: repo,
      crewId: 'crew_preserve_sets',
      message: 'După aceea vrem să prindem și Luna Noir, iar acum vrem un taco rapid.',
      nowMs: 1_000_200,
    });
    const crewAfterT2 = t2.snapshot.crews.crew_preserve_sets;
    expect(crewAfterT2.mustSeeSetIds).toEqual(
      expect.arrayContaining(['nova-k-bassline', 'travis-wave', 'luna-noir']),
    );
    // Earliest upcoming concert after 19:30 must still be TRAVIS WAVE (20:30), NOT LUNA NOIR (21:00)!
    expect(crewAfterT2.targetNextSetId).toBe('travis-wave');
    const activeFp = Object.values(t2.snapshot.flowPasses).find(
      (fp) => fp.crewId === 'crew_preserve_sets' && fp.status === 'ACTIVE',
    );
    expect(activeFp?.usableBudgetMinutes).toBe(45);

    // Turn 3: Explicit replaceMustSeeArtists = true replaces prior concerts with only LUNA NOIR
    const t3 = await executeAgentTool({
      repository: repo,
      crewId: 'crew_preserve_sets',
      toolName: 'update_crew_plan',
      args: {
        originZoneQuery: 'Plaza Central',
        mustSeeArtistQueries: ['LUNA NOIR'],
        replaceMustSeeArtists: true,
      },
      uiDirectives: {},
      nowMs: 1_000_300,
    });
    expect(t3.snapshot.crews.crew_preserve_sets.mustSeeSetIds).toEqual([
      'luna-noir',
    ]);
    expect(t3.snapshot.crews.crew_preserve_sets.targetNextSetId).toBe(
      'luna-noir',
    );

    // Turn 4: Explicit replaceMustSeeArtists = true with empty array clears concerts and targetNextSetId
    const t4 = await executeAgentTool({
      repository: repo,
      crewId: 'crew_preserve_sets',
      toolName: 'update_crew_plan',
      args: {
        mustSeeArtistQueries: [],
        replaceMustSeeArtists: true,
      },
      uiDirectives: {},
      nowMs: 1_000_400,
    });
    expect(t4.snapshot.crews.crew_preserve_sets.mustSeeSetIds).toEqual([]);
    expect(t4.snapshot.crews.crew_preserve_sets.targetNextSetId).toBeNull();
  });

  it('deduplicates multi-round function_call IDs and only persists geminiInteractionId when status is completed', async () => {
    const initial = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145,
    });
    const repo = new InMemoryCasFestivalRepository({ initialState: initial });

    // Part A: Multi-round cumulative steps with repeated fc_1 and duplicated fc_2
    let roundCalls = 0;
    const cumulativeClient: InteractionsCreateLike = {
      async create(params) {
        roundCalls += 1;
        if (roundCalls === 1) {
          return {
            id: 'int_r1_req',
            status: 'requires_action',
            output_text: null,
            steps: [
              {
                type: 'function_call',
                id: 'fc_1',
                name: 'update_crew_plan',
                arguments: {
                  groupSize: 2,
                  originZoneQuery: 'Plaza Central',
                  mustSeeArtistQueries: ['TRAVIS WAVE'],
                },
              },
            ],
          };
        }
        if (roundCalls === 2) {
          // Verify Round 1 sent only fc_1 result
          const inputs1 = params.input as Array<{ call_id: string }>;
          expect(inputs1.map((i) => i.call_id)).toEqual(['fc_1']);

          // Return cumulative steps repeating fc_1 + duplicating fc_2 twice!
          return {
            id: 'int_r2_req',
            status: 'requires_action',
            output_text: null,
            steps: [
              {
                type: 'function_call',
                id: 'fc_1',
                name: 'update_crew_plan',
                arguments: { groupSize: 8 }, // would corrupt groupSize to 8 if re-executed!
              },
              {
                type: 'function_result',
                call_id: 'fc_1',
                name: 'update_crew_plan',
                result: [],
              },
              {
                type: 'function_call',
                id: 'fc_2',
                name: 'create_queue_route',
                arguments: { stopQueries: ['taco-cartel'] },
              },
              {
                type: 'function_call',
                id: 'fc_2',
                name: 'create_queue_route',
                arguments: { stopQueries: ['taco-cartel'] },
              },
            ],
          };
        }

        // Round 3: Verify Round 2 sent ONLY fc_2 once, then return completed with historical function_call steps still attached
        const inputs2 = params.input as Array<{ call_id: string }>;
        expect(inputs2.map((i) => i.call_id)).toEqual(['fc_2']);
        return {
          id: 'int_r3_completed',
          status: 'completed',
          output_text: 'Traseul la Taco Cartel este gata!',
          steps: [
            {
              type: 'function_call',
              id: 'fc_1',
              name: 'update_crew_plan',
              arguments: { groupSize: 8 },
            },
            {
              type: 'function_call',
              id: 'fc_3_ignored_on_completed',
              name: 'update_crew_plan',
              arguments: { groupSize: 9 },
            },
          ],
        };
      },
    };

    const completedTurn = await runFestivalAgentTurn({
      repository: repo,
      crewId: 'crew_dedup_guard',
      message: 'Suntem 2 în Plaza, vrem Taco Cartel înainte de Travis Wave.',
      nowMs: 1_000_100,
      interactionsClientOverride: cumulativeClient,
    });

    expect(roundCalls).toBe(3);
    expect(completedTurn.toolCallsExecuted.map((t) => t.name)).toEqual([
      'update_crew_plan',
      'create_queue_route',
    ]);
    // groupSize stayed 2 (fc_1 was never re-run, and fc_3 on completed status was ignored)
    expect(completedTurn.snapshot.crews.crew_dedup_guard.groupSize).toBe(2);
    expect(
      completedTurn.snapshot.crews.crew_dedup_guard.geminiInteractionId,
    ).toBe('int_r3_completed');

    // Part B: Stalled 'requires_action' turn MUST NOT overwrite 'int_r3_completed'
    const stalledRequiresActionClient: InteractionsCreateLike = {
      async create() {
        return {
          id: 'int_stalled_requires_action',
          status: 'requires_action',
          output_text: null,
          steps: [],
        };
      },
    };

    const stalledTurn = await runFestivalAgentTurn({
      repository: repo,
      crewId: 'crew_dedup_guard',
      message: 'Mai avem timp de ceva?',
      nowMs: 1_000_200,
      interactionsClientOverride: stalledRequiresActionClient,
    });

    expect(
      stalledTurn.snapshot.crews.crew_dedup_guard.geminiInteractionId,
    ).toBe('int_r3_completed');
    expect(stalledTurn.interactionId).toBe('int_r3_completed');
    expect(stalledTurn.fallbackUsed).toBe(true);
    expect(stalledTurn.replyText).not.toContain(
      'Am actualizat programul și ruta voastră',
    );

    // Part C: 'failed' interaction status after read-only tool MUST NOT overwrite 'int_r3_completed' or return fabricated mutation text
    let failRound = 0;
    let firstPromptSeen = '';
    const failedMidTurnClient: InteractionsCreateLike = {
      async create(params) {
        failRound += 1;
        if (failRound === 1) {
          firstPromptSeen = typeof params.input === 'string' ? params.input : '';
          return {
            id: 'int_fail_r1',
            status: 'requires_action',
            output_text: null,
            steps: [
              {
                type: 'function_call',
                id: 'fc_ctx',
                name: 'get_festival_context',
                arguments: {},
              },
            ],
          };
        }
        return {
          id: 'int_fail_r2',
          status: 'failed',
          output_text: null,
          steps: [],
        };
      },
    };

    const failedTurn = await runFestivalAgentTurn({
      repository: repo,
      crewId: 'crew_dedup_guard',
      message: 'Ce oră e acum?',
      nowMs: 1_000_300,
      interactionsClientOverride: failedMidTurnClient,
    });

    expect(firstPromptSeen).toContain('concerteSelectate=TRAVIS WAVE');
    expect(firstPromptSeen).toContain('traseuCoada=Taco Cartel');
    expect(
      failedTurn.snapshot.crews.crew_dedup_guard.geminiInteractionId,
    ).toBe('int_r3_completed');
    expect(failedTurn.interactionId).toBe('int_r3_completed');
    expect(failedTurn.fallbackUsed).toBe(true);
    expect(failedTurn.replyText).not.toContain(
      'Am actualizat programul și ruta voastră',
    );
  });

  it('advances departure stage, queue budget, and slot feasibility across later festival hours without locking onto past boundOriginSetId or targetNextSetId, and skips concerts starting before departMin', async () => {
    const initial = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145, // 19:05
    });
    const repo = new InMemoryCasFestivalRepository({ initialState: initial });

    // 1. At 19:05, crew stays at KINETIK (19:00–19:50, departMin = 1190) and lists RAVEN 808 (19:35 < 19:50) + TRAVIS WAVE (20:30)
    const planAtKinetik = await executeAgentTool({
      repository: repo,
      crewId: 'crew_late_timeline',
      toolName: 'update_crew_plan',
      args: {
        groupSize: 3,
        stayUntilArtistOrTimeQuery: 'KINETIK',
        mustSeeArtistQueries: ['RAVEN 808', 'TRAVIS WAVE', 'SAINT JADE'],
        bufferMinutes: 15,
      },
      uiDirectives: {},
      nowMs: 1_000_100,
    });
    expect(planAtKinetik.ok).toBe(true);
    // RAVEN 808 starts at 19:35 (before 19:50 departure), so targetNextSetId must be TRAVIS WAVE (20:30)!
    expect(
      planAtKinetik.snapshot.crews.crew_late_timeline.targetNextSetId,
    ).toBe('travis-wave');

    const queueAfterKinetik = await executeAgentTool({
      repository: repo,
      crewId: 'crew_late_timeline',
      toolName: 'create_queue_route',
      args: { stopQueries: ['food'] },
      uiDirectives: {},
      nowMs: 1_000_150,
    });
    expect(queueAfterKinetik.ok).toBe(true);
    expect(queueAfterKinetik.payload.originAnchorId).toBe('Pulse Stage');
    expect(queueAfterKinetik.payload.departMin).toBe(1190); // 19:50
    expect(queueAfterKinetik.payload.targetArrivalMin).toBe(1215); // 20:15
    expect(queueAfterKinetik.payload.usableBudgetMinutes).toBe(25); // 20:15 - 19:50 = 25m, NOT 0!

    // 2. Operator jumps demo clock on /staff to 21:10 (1270) — middle of TRAVIS WAVE (20:30–21:45 on Main Stage)
    await repo.executeCommand(
      {
        type: 'SET_CLOCK',
        mode: 'FESTIVAL_ANCHOR',
        setFestivalMinutes: 1270, // 21:10
      },
      1_000_200,
    );

    const queueDuringTravis = await executeAgentTool({
      repository: repo,
      crewId: 'crew_late_timeline',
      toolName: 'create_queue_route',
      args: { stopQueries: ['drinks'] },
      uiDirectives: {},
      nowMs: 1_000_250,
    });
    expect(queueDuringTravis.ok).toBe(true);
    // TRAVIS WAVE (Main Stage, ends 21:45 = 1305) supersedes earlier KINETIK (Pulse Stage, ended 19:50),
    // and next concert advances to SAINT JADE (22:45 = 1365, targetArrival 22:30 = 1350 -> 45m budget)!
    expect(queueDuringTravis.payload.originAnchorId).toBe('Main Stage');
    expect(queueDuringTravis.payload.departMin).toBe(1305);
    expect(queueDuringTravis.payload.targetArrivalMin).toBe(1350);
    expect(queueDuringTravis.payload.usableBudgetMinutes).toBe(45);

    // 3. Operator jumps demo clock to 21:50 (1310) after TRAVIS WAVE finishes; booking Giant Wheel before SAINT JADE (22:45) succeeds!
    await repo.executeCommand(
      {
        type: 'SET_CLOCK',
        mode: 'FESTIVAL_ANCHOR',
        setFestivalMinutes: 1310, // 21:50
      },
      1_000_300,
    );

    const lateWheelBooking = await executeAgentTool({
      repository: repo,
      crewId: 'crew_late_timeline',
      toolName: 'book_session_or_join_standby',
      args: { experienceQuery: 'giant-wheel' },
      uiDirectives: {},
      nowMs: 1_000_350,
    });
    expect(lateWheelBooking.ok).toBe(true);
    expect(lateWheelBooking.payload.booked).toBe(true);

    // 4. Toggling mustSeeSetIds directly (as Lineup UI does without passing targetNextSetId) keeps targetNextSetId & boundOriginSetId synchronized
    const afterLineupToggle = await repo.executeCommand(
      {
        type: 'UPSERT_CREW',
        crewId: 'crew_late_timeline',
        mustSeeSetIds: ['kobra-x'], // 00:15 Main Stage; removes KINETIK & SAINT JADE
      },
      1_000_400,
    );
    expect(afterLineupToggle.ok).toBe(true);
    expect(
      afterLineupToggle.snapshot.crews.crew_late_timeline.boundOriginSetId,
    ).toBeNull();
    expect(
      afterLineupToggle.snapshot.crews.crew_late_timeline.targetNextSetId,
    ).toBe('kobra-x');
  });

  it('fails over mid-turn function_result continuations across live models without dropping Round 2 tools or falling back after read-only Round 1 tools', async () => {
    resetGeminiModelCooldownsForTests();
    const initial = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145,
    });
    const repo = new InMemoryCasFestivalRepository({ initialState: initial });

    // Scenario A: Round 1 executes read-only evaluate_itinerary_and_slots on gemini-4-hydrogen,
    // Round 2 hits 429 on gemini-4-hydrogen -> fails over function_result to gemini-3.8-flash cleanly!
    const seenA: Array<{ model: string; prevId?: string }> = [];
    const readOnlyFailoverClient: InteractionsCreateLike = {
      async create(req) {
        seenA.push({ model: req.model, prevId: req.previous_interaction_id });
        expect(req.generation_config?.thinking_level).toBe('high');
        if (seenA.length === 1) {
          expect(req.model).toBe('gemini-4-hydrogen');
          return {
            id: 'int_ro_r1',
            status: 'requires_action',
            output_text: null,
            steps: [
              {
                type: 'function_call',
                id: 'fc_eval_1',
                name: 'evaluate_itinerary_and_slots',
                arguments: { experienceQuery: 'giant-wheel' },
              },
            ],
          };
        }
        if (req.model === 'gemini-4-hydrogen') {
          const err = Object.assign(new Error('429 Rate limit exceeded'), {
            name: 'RateLimitError',
            status: 429,
          });
          throw err;
        }
        expect(req.model).toBe('gemini-3.8-flash');
        expect(req.previous_interaction_id).toBe('int_ro_r1');
        expect(Array.isArray(req.tools)).toBe(true);
        return {
          id: 'int_ro_r2_ok',
          status: 'completed',
          output_text: 'La Nibiru Giant Wheel avem locuri libere de la 19:20!',
          steps: [],
        };
      },
    };

    const turnA = await runFestivalAgentTurn({
      repository: repo,
      crewId: 'crew_midturn_ro',
      message: 'Ce locuri libere sunt la Giant Wheel?',
      nowMs: 1_000_100,
      interactionsClientOverride: readOnlyFailoverClient,
      enableModelFailover: true,
    });
    expect(turnA.fallbackUsed).toBe(false);
    expect(turnA.modelUsed).toBe('gemini-3.8-flash');
    expect(turnA.interactionId).toBe('int_ro_r2_ok');

    // Scenario B: Round 1 executes ONLY update_crew_plan on gemini-4-hydrogen, Round 2 hits 429 on
    // gemini-4-hydrogen AND 503 on gemini-3.8-flash -> backup gemini-3.5-flash-lite receives tools,
    // emits book_session_or_join_standby in Round 2, and completes booking!
    resetGeminiModelCooldownsForTests();
    let callsB = 0;
    const multiStepFailoverClient: InteractionsCreateLike = {
      async create(req) {
        callsB += 1;
        expect(req.generation_config?.thinking_level).toBe('high');
        if (callsB === 1) {
          expect(req.model).toBe('gemini-4-hydrogen');
          return {
            id: 'int_ms_r1',
            status: 'requires_action',
            output_text: null,
            steps: [
              {
                type: 'function_call',
                id: 'fc_upd_only',
                name: 'update_crew_plan',
                arguments: {
                  groupSize: 3,
                  originZoneQuery: 'Plaza Central',
                  mustSeeArtistQueries: ['LUNA NOIR'],
                },
              },
            ],
          };
        }
        if (callsB === 2 && req.model === 'gemini-4-hydrogen') {
          throw Object.assign(new Error('429 Quota exceeded'), {
            status: 429,
          });
        }
        if (callsB === 3 && req.model === 'gemini-3.8-flash') {
          throw Object.assign(new Error('503 Service overloaded'), {
            status: 503,
          });
        }
        if (callsB === 4) {
          expect(req.model).toBe('gemini-3.5-flash-lite');
          expect(req.previous_interaction_id).toBe('int_ms_r1');
          expect(req.tools?.length).toBeGreaterThan(0);
          return {
            id: 'int_ms_r2_book',
            status: 'requires_action',
            output_text: null,
            steps: [
              {
                type: 'function_call',
                id: 'fc_book_r2',
                name: 'book_session_or_join_standby',
                arguments: { experienceQuery: 'vr-arena' },
              },
            ],
          };
        }
        expect(req.model).toBe('gemini-3.5-flash-lite');
        expect(req.previous_interaction_id).toBe('int_ms_r2_book');
        return {
          id: 'int_ms_r3_done',
          status: 'completed',
          output_text: 'Rezervat la VR Laser Arena pentru 3 persoane!',
          steps: [],
        };
      },
    };

    const turnB = await runFestivalAgentTurn({
      repository: repo,
      crewId: 'crew_midturn_multistep',
      message: 'Suntem 3 în Plaza, vrem la VR Laser Arena înainte de Luna Noir.',
      nowMs: 1_000_200,
      interactionsClientOverride: multiStepFailoverClient,
      enableModelFailover: true,
    });
    expect(turnB.fallbackUsed).toBe(false);
    expect(turnB.modelUsed).toBe('gemini-3.5-flash-lite');
    expect(turnB.toolCallsExecuted.map((t) => t.name)).toEqual([
      'update_crew_plan',
      'book_session_or_join_standby',
    ]);
    expect(
      Object.values(turnB.snapshot.bookings).some(
        (b) =>
          b.crewId === 'crew_midturn_multistep' &&
          b.venueId === 'vr-laser-arena' &&
          b.partySize === 3,
      ),
    ).toBe(true);
  });

  it('enforces causal update_crew_plan execution before parallel booking tools while preserving original function_result call_id order, and classifies RPC body/timeout errors accurately', async () => {
    const initial = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145,
    });
    const repo = new InMemoryCasFestivalRepository({ initialState: initial });

    let round = 0;
    const outOfOrderParallelClient: InteractionsCreateLike = {
      async create(req) {
        round += 1;
        if (round === 1) {
          // Model emits book_session_or_join_standby FIRST and update_crew_plan({ groupSize: 5 }) SECOND!
          return {
            id: 'int_ooo_1',
            status: 'requires_action',
            output_text: null,
            steps: [
              {
                type: 'function_call',
                id: 'call_first_book',
                name: 'book_session_or_join_standby',
                arguments: { experienceQuery: 'video-booth' },
              },
              {
                type: 'function_call',
                id: 'call_second_update',
                name: 'update_crew_plan',
                arguments: { groupSize: 5 },
              },
            ],
          };
        }
        const results = req.input as Array<{ call_id: string; name: string }>;
        // Returned function_result array keeps the model's original call_id order
        expect(results.map((r) => r.call_id)).toEqual([
          'call_first_book',
          'call_second_update',
        ]);
        return {
          id: 'int_ooo_2',
          status: 'completed',
          output_text:
            'Pentru 5 persoane vă recomandăm VR Laser Arena sau Nibiru Giant Wheel.',
          steps: [],
        };
      },
    };

    const res = await runFestivalAgentTurn({
      repository: repo,
      crewId: 'crew_ooo_five',
      message: 'Suntem 5 persoane și vrem la Video Booth.',
      nowMs: 1_000_100,
      interactionsClientOverride: outOfOrderParallelClient,
    });

    // Executed update_crew_plan FIRST so groupSize=5 prevented a stale groupSize=2 booking on 4-seat Video Booth!
    expect(res.toolCallsExecuted.map((t) => t.name)).toEqual([
      'update_crew_plan',
      'book_session_or_join_standby',
    ]);
    expect(res.snapshot.crews.crew_ooo_five.groupSize).toBe(5);
    expect(
      Object.values(res.snapshot.bookings).some(
        (b) => b.crewId === 'crew_ooo_five',
      ),
    ).toBe(false);

    // Verify error classification on RPC body arrays, timeouts, and 400 client errors
    const rpcDailyErr = Object.assign(
      new Error('429 API error occurred: {"httpMeta":{}}'),
      {
        statusCode: 429,
        body: '[{"error":{"code":429,"message":"Quota exceeded: GenerateRequestsPerDayPerProjectPerModel-FreeTier. Please retry in 3h1s."}}]',
      },
    );
    const rpcClass = classifyUpstreamGeminiError(rpcDailyErr);
    expect(rpcClass.failoverEligible).toBe(true);
    expect(rpcClass.dailyQuotaExhausted).toBe(true);
    expect(rpcClass.retryCooldownMs).toBe(60 * 60_000);

    const timeoutErr = Object.assign(new Error('Request timed out.'), {
      name: 'APIConnectionTimeoutError',
    });
    expect(classifyUpstreamGeminiError(timeoutErr).failoverEligible).toBe(true);

    const badPrevIdErr = Object.assign(
      new Error('Invalid previous_interaction_id'),
      { status: 400 },
    );
    expect(classifyUpstreamGeminiError(badPrevIdErr).failoverEligible).toBe(
      false,
    );

    expect(
      isEnglishPrompt(
        'We are 3 friends in Plaza Central, we want to book VR Laser Arena before Luna Noir.',
      ),
    ).toBe(true);
    expect(isEnglishPrompt('Cancel my booking')).toBe(true);
    expect(isEnglishPrompt('Where are the concerts?')).toBe(true);
    expect(
      isEnglishPrompt(
        'Suntem 3 prieteni în Plaza Central, vrem la VR Laser Arena înainte de Luna Noir.',
      ),
    ).toBe(false);
    expect(
      isEnglishPrompt('La Side Stage la Video Booth cu 15 minute rezerva'),
    ).toBe(false);
    expect(isEnglishPrompt('Accept oferta la VR Laser Arena')).toBe(false);
    expect(isEnglishPrompt('Anuleaza rezervarea la Video Booth')).toBe(false);
    expect(isLiveGeminiNetworkAllowed()).toBe(
      process.env.RUN_LIVE_GEMINI_E2E === '1',
    );
  });

  it('pre-injects full live festival digest, guards matchArtistSet stop-words, preserves boundOriginSetId on echoed origin, and computes overlaps & multi-window budgets', async () => {
    const initial = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145, // 19:05
    });
    const repo = new InMemoryCasFestivalRepository({ initialState: initial });

    // 1. matchArtistSet must reject generic stop-words & short noise while matching real artists
    for (const stopQuery of [
      'the',
      'crew',
      'live',
      'stage',
      'main',
      'side',
      'pulse',
      'ro',
      'b2b',
      'random',
      'concert',
      'ora',
      'k',
      'x',
    ]) {
      expect(
        matchArtistSet(stopQuery, initial.effectiveLineup),
        `Expected stop-word "${stopQuery}" not to match any artist`,
      ).toBeNull();
    }
    expect(matchArtistSet('NOVA K', initial.effectiveLineup)?.id).toBe(
      'nova-k-bassline',
    );
    expect(matchArtistSet('808', initial.effectiveLineup)?.id).toBe(
      'raven-808',
    );
    expect(matchArtistSet('Delia Vex', initial.effectiveLineup)?.id).toBe(
      'delia-vex',
    );

    // 2. Bind crew to NOVA K & BASSLINE @ Side Stage (18:45-19:30), then echo unchanged originZoneQuery='Side Stage'
    await executeAgentTool({
      repository: repo,
      crewId: 'crew_ctx_audit',
      toolName: 'update_crew_plan',
      args: {
        groupSize: 3,
        originZoneQuery: 'Side Stage',
        stayUntilArtistOrTimeQuery: 'NOVA K',
        mustSeeArtistQueries: ['TRAVIS WAVE', 'SAINT JADE', 'KOBRA X'],
      },
      uiDirectives: {},
      nowMs: 1_000_100,
    });

    const echoRes = await executeAgentTool({
      repository: repo,
      crewId: 'crew_ctx_audit',
      toolName: 'update_crew_plan',
      args: {
        originZoneQuery: 'Side Stage', // Echoing unchanged current stage!
        bufferMinutes: 10,
      },
      uiDirectives: {},
      nowMs: 1_000_200,
    });
    expect(echoRes.snapshot.crews.crew_ctx_audit.boundOriginSetId).toBe(
      'nova-k-bassline',
    );
    expect(echoRes.payload.overlapWarnings).toEqual([]);
    const freeWins = echoRes.payload.freeWindows as Array<{
      toArtist: string;
      usableBudgetMinutes: number;
    }>;
    expect(freeWins).toHaveLength(3);
    expect(freeWins.map((w) => w.toArtist)).toEqual([
      'TRAVIS WAVE',
      'SAINT JADE',
      'KOBRA X',
    ]);
    expect(freeWins.every((w) => w.usableBudgetMinutes >= 20)).toBe(true);

    // 3. Adding an overlapping concert (LUNA NOIR 21:00-22:00 vs TRAVIS WAVE 20:30-21:45), a past concert (YUNG DRIFT 17:00-17:50), and an unmatched query
    const warnRes = await executeAgentTool({
      repository: repo,
      crewId: 'crew_ctx_audit',
      toolName: 'update_crew_plan',
      args: {
        mustSeeArtistQueries: ['LUNA NOIR', 'YUNG DRIFT', 'DJ INEXISTENT 999'],
      },
      uiDirectives: {},
      nowMs: 1_000_300,
    });
    expect(warnRes.payload.unmatchedArtistQueries).toEqual([
      'DJ INEXISTENT 999',
    ]);
    expect(
      (warnRes.payload.overlapWarnings as string[]).some(
        (w) => w.includes('TRAVIS WAVE') && w.includes('LUNA NOIR'),
      ),
    ).toBe(true);
    expect(
      (warnRes.payload.pastOrStartedWarnings as string[]).some((w) =>
        w.includes('YUNG DRIFT'),
      ),
    ).toBe(true);

    // 4. Removing overlapping & past concerts via removeMustSeeArtistQueries clears warnings cleanly
    const cleanedRes = await executeAgentTool({
      repository: repo,
      crewId: 'crew_ctx_audit',
      toolName: 'update_crew_plan',
      args: {
        removeMustSeeArtistQueries: ['LUNA NOIR', 'YUNG DRIFT'],
      },
      uiDirectives: {},
      nowMs: 1_000_400,
    });
    expect(cleanedRes.payload.overlapWarnings).toEqual([]);
    expect(cleanedRes.payload.pastOrStartedWarnings).toEqual([]);

    // 5. buildCompactContextHeader & get_festival_context expose full digest (genres, headliners, 14 venues, walk times, activeFlowPasses)
    await executeAgentTool({
      repository: repo,
      crewId: 'crew_ctx_audit',
      toolName: 'create_queue_route',
      args: { stopQueries: ['taco-cartel'] },
      uiDirectives: {},
      nowMs: 1_000_450,
    });
    const snap = await repo.getSnapshot(1_000_500);
    const header = buildCompactContextHeader(snap, 'crew_ctx_audit');
    expect(header).toContain('LINEUP LIVE & VIITOR:');
    expect(header).toContain('TRAVIS WAVE [id=travis-wave]');
    expect(header).toContain('HEADLINER');
    expect(header).toContain('LOCATII FESTIVAL');
    expect(header).toContain('Taco Cartel');
    expect(header).toContain('ferestreLibere=F1[');

    const ctxTool = await executeAgentTool({
      repository: repo,
      crewId: 'crew_ctx_audit',
      toolName: 'get_festival_context',
      args: {},
      uiDirectives: {},
      nowMs: 1_000_550,
    });
    expect((ctxTool.payload.activeFlowPasses as unknown[]).length).toBe(1);
    const lineupItems = ctxTool.payload.lineup as Array<{
      id: string;
      genre: string;
      isHeadliner: boolean;
      temporalStatus: string;
    }>;
    const travisItem = lineupItems.find((s) => s.id === 'travis-wave');
    expect(travisItem?.isHeadliner).toBe(true);
    expect(travisItem?.genre).toContain('Trap');
    expect(travisItem?.temporalStatus).toBe('UPCOMING');
  });

  it('clears orphaned chainedFlowVenueIds on CANCEL_FLOW_PASS, reconciles FlowQueuePass window on UPSERT_CREW, and supports manage_active_passes cancel/reroute', async () => {
    const initial = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145,
    });
    const repo = new InMemoryCasFestivalRepository({ initialState: initial });

    await repo.executeCommand(
      {
        type: 'UPSERT_CREW',
        crewId: 'crew_flow_reconcile',
        groupSize: 3,
        originAnchorId: 'ENTRY_QR',
        mustSeeSetIds: ['travis-wave'],
        bufferMinutes: 15,
      },
      1_000_100,
    );

    const createdRoute = await executeAgentTool({
      repository: repo,
      crewId: 'crew_flow_reconcile',
      toolName: 'create_queue_route',
      args: { stopQueries: ['smash-burger-lab'] },
      uiDirectives: {},
      nowMs: 1_000_200,
    });
    expect(createdRoute.ok).toBe(true);
    expect(
      createdRoute.snapshot.crews.crew_flow_reconcile.chainedFlowVenueIds,
    ).toEqual(['smash-burger-lab']);

    // Update crew origin & groupSize -> active FlowQueuePass window fields & virtualQueue reconcile automatically!
    const updatedCrew = await repo.executeCommand(
      {
        type: 'UPSERT_CREW',
        crewId: 'crew_flow_reconcile',
        groupSize: 4,
        originAnchorId: 'Side Stage',
        boundOriginSetId: 'nova-k-bassline',
        mustSeeSetIds: ['nova-k-bassline', 'saint-jade'],
        bufferMinutes: 20,
      },
      1_000_300,
    );
    const reconciledFp = Object.values(updatedCrew.snapshot.flowPasses).find(
      (fp) => fp.crewId === 'crew_flow_reconcile' && fp.status === 'ACTIVE',
    )!;
    expect(reconciledFp.partySize).toBe(4);
    expect(reconciledFp.originAnchorId).toBe('Side Stage');
    expect(reconciledFp.nextStage).toBe('Main Stage');
    // saint-jade starts 22:45 (1365), buffer 20 -> targetArrival 1345, depart 19:30 (1170) -> usable 175
    expect(reconciledFp.targetArrivalMin).toBe(1345);
    expect(reconciledFp.usableBudgetMinutes).toBe(175);

    // Stage delay on Main Stage (+15m) also updates active FlowQueuePass targetArrivalMin & usableBudgetMinutes!
    const delayedStage = await repo.executeCommand(
      {
        type: 'SET_STAGE_OVERRIDE',
        kind: 'STAGE_DELAY',
        stage: 'Main Stage',
        delayMinutes: 15,
      },
      1_000_350,
    );
    const delayedFp = Object.values(delayedStage.snapshot.flowPasses).find(
      (fp) => fp.crewId === 'crew_flow_reconcile' && fp.status === 'ACTIVE',
    )!;
    expect(delayedFp.targetArrivalMin).toBe(1360);
    expect(delayedFp.usableBudgetMinutes).toBe(190);
    await repo.executeCommand(
      { type: 'SET_STAGE_OVERRIDE', kind: 'CLEAR_ALL' },
      1_000_360,
    );

    // Switching stayUntil between manual time and artist mutually clears stale departure fields
    const manualStay = await executeAgentTool({
      repository: repo,
      crewId: 'crew_flow_reconcile',
      toolName: 'update_crew_plan',
      args: { stayUntilArtistOrTimeQuery: '20:10' },
      uiDirectives: {},
      nowMs: 1_000_370,
    });
    expect(
      manualStay.snapshot.crews.crew_flow_reconcile.boundOriginSetId,
    ).toBeNull();
    expect(
      manualStay.snapshot.crews.crew_flow_reconcile.manualAvailableFromMin,
    ).toBe(1210);

    const artistStay = await executeAgentTool({
      repository: repo,
      crewId: 'crew_flow_reconcile',
      toolName: 'update_crew_plan',
      args: { stayUntilArtistOrTimeQuery: 'NOVA K' },
      uiDirectives: {},
      nowMs: 1_000_380,
    });
    expect(
      artistStay.snapshot.crews.crew_flow_reconcile.boundOriginSetId,
    ).toBe('nova-k-bassline');
    expect(
      artistStay.snapshot.crews.crew_flow_reconcile.manualAvailableFromMin,
    ).toBeNull();

    // Reroute active stop via manage_active_passes
    const rerouted = await executeAgentTool({
      repository: repo,
      crewId: 'crew_flow_reconcile',
      toolName: 'manage_active_passes',
      args: {
        action: 'REROUTE_QUEUE_STOP',
        venueOrExperienceQuery: 'smash-burger-lab',
        newVenueQuery: 'taco-cartel',
      },
      uiDirectives: {},
      nowMs: 1_000_400,
    });
    expect(rerouted.ok).toBe(true);
    expect(
      rerouted.snapshot.crews.crew_flow_reconcile.chainedFlowVenueIds,
    ).toEqual(['taco-cartel']);

    // Cancel queue route via manage_active_passes -> clears orphaned chainedFlowVenueIds!
    const cancelled = await executeAgentTool({
      repository: repo,
      crewId: 'crew_flow_reconcile',
      toolName: 'manage_active_passes',
      args: { action: 'CANCEL_QUEUE_ROUTE' },
      uiDirectives: {},
      nowMs: 1_000_500,
    });
    expect(cancelled.ok).toBe(true);
    expect(
      cancelled.snapshot.crews.crew_flow_reconcile.chainedFlowVenueIds,
    ).toEqual([]);
  });

  it('defers blind booking/routing co-emitted with get_festival_context in the same parallel batch, persists Redis cooldowns across invocations, and injects chat transcript fallback', async () => {
    resetGeminiModelCooldownsForTests();
    const kv = new Map<string, string>();
    const hashes = new Map<string, Record<string, string>>();
    const fakeRedis = {
      async mget(...keys: string[]) {
        const flat = Array.isArray(keys[0])
          ? (keys[0] as unknown as string[])
          : keys;
        return flat.map((k) => kv.get(k) ?? null);
      },
      async eval(_script: string, keys: string[], args: string[]) {
        const [verKey, stateKey] = keys;
        const [expectedVer, nextVer, serializedState] = args;
        const cur = kv.get(verKey);
        if ((!cur && expectedVer === '0') || cur === expectedVer) {
          kv.set(verKey, String(nextVer));
          kv.set(stateKey, String(serializedState));
          return 1;
        }
        return 0;
      },
      async hset(key: string, fields: Record<string, number>) {
        const asStrings = Object.fromEntries(
          Object.entries(fields).map(([k, v]) => [k, String(v)]),
        );
        hashes.set(key, { ...(hashes.get(key) ?? {}), ...asStrings });
        return 1;
      },
      async hgetall(key: string) {
        return hashes.get(key) ?? null;
      },
      async expire() {
        return 1;
      },
    } as unknown as Redis;

    const upstashRepo1 = new UpstashCasFestivalRepository(fakeRedis);

    // Turn 1: gemini-4-hydrogen hits daily 429 -> fails over to gemini-3.8-flash;
    // in Round 1 gemini-3.8-flash emits [get_festival_context, create_queue_route] in the SAME batch!
    // create_queue_route MUST be deferred until Round 2 after get_festival_context is read!
    let roundCalls = 0;
    const batchSafetyClient: InteractionsCreateLike = {
      async create(req) {
        roundCalls += 1;
        if (req.model === 'gemini-4-hydrogen') {
          throw Object.assign(
            new Error(
              '429 Quota exceeded: GenerateRequestsPerDay. Please retry in 2h0m0s.',
            ),
            { status: 429 },
          );
        }
        expect(req.model).toBe('gemini-3.8-flash');
        if (roundCalls === 2) {
          return {
            id: 'int_batch_r1',
            status: 'requires_action',
            output_text: null,
            steps: [
              {
                type: 'function_call',
                id: 'fc_ctx',
                name: 'get_festival_context',
                arguments: {},
              },
              {
                type: 'function_call',
                id: 'fc_upd_in_batch',
                name: 'update_crew_plan',
                arguments: {
                  groupSize: 3,
                  mustSeeArtistQueries: ['RAVEN 808', 'AZTECA RO', 'KOBRA X'],
                },
              },
              {
                type: 'function_call',
                id: 'fc_premature_route',
                name: 'create_queue_route',
                arguments: { stopQueries: ['food'] },
              },
            ],
          };
        }
        if (roundCalls === 3) {
          const results = req.input as Array<{
            call_id: string;
            result: Array<{ text: string }>;
          }>;
          // update_crew_plan ran BEFORE get_festival_context even when emitted second!
          const ctxPayload = JSON.parse(
            results.find((r) => r.call_id === 'fc_ctx')!.result[0]!.text,
          ) as { crew: { groupSize: number } };
          expect(ctxPayload.crew.groupSize).toBe(3);
          const deferredPayload = JSON.parse(
            results.find((r) => r.call_id === 'fc_premature_route')!.result[0]!
              .text,
          ) as { deferredUntilContextRead?: boolean };
          expect(deferredPayload.deferredUntilContextRead).toBe(true);
          return {
            id: 'int_batch_r2',
            status: 'requires_action',
            output_text: null,
            steps: [
              {
                type: 'function_call',
                id: 'fc_verified_route',
                name: 'create_queue_route',
                arguments: { stopQueries: ['taco-cartel'] },
              },
            ],
          };
        }
        return {
          id: 'int_batch_done',
          status: 'completed',
          output_text:
            'V-am ales RAVEN 808 (Side Stage), TRAVIS WAVE (Main Stage) și SAINT JADE (Main Stage), plus Taco Cartel în pauză!',
          steps: [],
        };
      },
    };

    const t1 = await runFestivalAgentTurn({
      repository: upstashRepo1,
      crewId: 'crew_serverless_mem',
      message:
        'suntem 3 insi, vreau sa merg la 3 concerte random recomandate de tine si vreau sa mananc intre ele de 2 ori undeva',
      nowMs: 1_000_100,
      interactionsClientOverride: batchSafetyClient,
      enableModelFailover: true,
    });
    expect(t1.modelUsed).toBe('gemini-3.8-flash');
    expect(t1.toolCallsExecuted.map((t) => t.name)).toEqual([
      'update_crew_plan',
      'get_festival_context',
      'create_queue_route',
    ]);

    // Simulate a brand-new cold serverless Lambda invocation: clear in-process Map, instantiate fresh Upstash repo,
    // AND simulate expired previous_interaction_id (400) so recentMessages transcript fallback is exercised!
    clearInProcessModelCooldownsOnlyForTests();
    const upstashRepo2 = new UpstashCasFestivalRepository(fakeRedis);
    const modelsTriedOnColdLambda: string[] = [];
    let sawTranscriptOnRetry = false;

    const coldLambdaTurn2Client: InteractionsCreateLike = {
      async create(req) {
        modelsTriedOnColdLambda.push(req.model);
        if (req.previous_interaction_id) {
          throw Object.assign(new Error('400 Invalid previous_interaction_id'), {
            status: 400,
          });
        }
        expect(typeof req.input).toBe('string');
        if (
          typeof req.input === 'string' &&
          req.input.includes('[ISTORIC CONVERSAȚIE RECENTĂ]') &&
          req.input.includes('RAVEN 808 (Side Stage)')
        ) {
          sawTranscriptOnRetry = true;
        }
        return {
          id: 'int_turn2_transcript_ok',
          status: 'completed',
          output_text:
            'RAVEN 808 este la Side Stage (19:35–20:20), iar TRAVIS WAVE și SAINT JADE sunt la Main Stage!',
          steps: [],
        };
      },
    };

    const t2 = await runFestivalAgentTurn({
      repository: upstashRepo2,
      crewId: 'crew_serverless_mem',
      message: 'si concertele unde sunt',
      recentMessages: [
        {
          role: 'user',
          text: 'suntem 3 insi, vreau sa merg la 3 concerte random recomandate de tine si vreau sa mananc intre ele de 2 ori undeva',
        },
        {
          role: 'assistant',
          text: t1.replyText,
        },
      ],
      nowMs: 1_000_500,
      interactionsClientOverride: coldLambdaTurn2Client,
      enableModelFailover: true,
    });

    // Must have skipped gemini-4-hydrogen immediately thanks to Redis-persisted cooldown!
    expect(modelsTriedOnColdLambda[0]).toBe('gemini-3.8-flash');
    expect(modelsTriedOnColdLambda).not.toContain('gemini-4-hydrogen');
    expect(sawTranscriptOnRetry).toBe(true);
    expect(t2.fallbackUsed).toBe(false);
    expect(t2.replyText).toContain('Side Stage');

    // Also verify deterministic fallback planner handles "3 concerte random ... vreau sa mananc intre ele de 2 ori" -> "si concertele unde sunt" end-to-end!
    const localRepo = new InMemoryCasFestivalRepository({
      initialState: createDefaultLiveFestivalState(1_000_000, {
        forceAnchorMinutes: 1145,
      }),
    });
    const fb1 = await runDeterministicFallbackPlanner({
      repository: localRepo,
      crewId: 'crew_fb_concerts',
      message:
        'suntem 3 insi, vreau sa merg la 3 concerte random recomandate de tine si vreau sa mananc intre ele de 2 ori undeva',
      nowMs: 1_000_100,
    });
    expect(fb1.snapshot.crews.crew_fb_concerts.groupSize).toBe(3);
    expect(fb1.snapshot.crews.crew_fb_concerts.mustSeeSetIds).toHaveLength(3);
    expect(fb1.replyText).toMatch(/Stage/);
    // Must recognize "mananc", create a FlowQueuePass anchored to the inter-concert break (>= 60m budget, not the 15m pre-Raven gap!), and recommend a 2nd food stop!
    const fb1Pass = Object.values(fb1.snapshot.flowPasses).find(
      (fp) => fp.crewId === 'crew_fb_concerts' && fp.status === 'ACTIVE',
    );
    expect(fb1Pass).toBeDefined();
    expect(fb1Pass?.usableBudgetMinutes).toBeGreaterThanOrEqual(60);
    expect(fb1.replyText).toMatch(/a doua pauză/i);

    const fb2 = await runDeterministicFallbackPlanner({
      repository: localRepo,
      crewId: 'crew_fb_concerts',
      message: 'si concertele unde sunt',
      nowMs: 1_000_200,
    });
    expect(fb2.replyText).toMatch(/Main Stage|Side Stage|Pulse Stage/);
    resetGeminiModelCooldownsForTests();
  });
});
