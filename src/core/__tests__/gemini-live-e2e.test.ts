import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { POST as postVercelAgentHandler } from '../../../api/agent.js';
import {
  GEMINI_LIVE_MODELS,
  resolveGeminiApiKey,
  runFestivalAgentTurn,
} from '../agent/geminiFestivalAgent.js';
import { createDefaultLiveFestivalState } from '../domain/seed.js';
import { InMemoryCasFestivalRepository } from '../repository/festivalRepository.js';

describe('Secret Hygiene & .gitignore Protection for .env.local', () => {
  it('strictly gitignores .env.local, keeps it untracked in git, and never hardcodes GEMINI_API_KEY in source or test files', () => {
    const repoRoot = process.cwd();
    const gitignoreRaw = fs.readFileSync(
      path.join(repoRoot, '.gitignore'),
      'utf8',
    );
    expect(gitignoreRaw).toMatch(/^\.env\.local$/m);
    expect(gitignoreRaw).toMatch(/^\*\.local$/m);
    expect(gitignoreRaw).toMatch(/^envlocal$/m);

    // Confirm git itself ignores both .env.local and literal envlocal and does not track them in the index
    const ignored = execFileSync(
      'git',
      ['check-ignore', '.env.local', 'envlocal'],
      {
        cwd: repoRoot,
        encoding: 'utf8',
      },
    )
      .trim()
      .split(/\r?\n/)
      .map((s) => s.trim());
    expect(ignored).toEqual(['.env.local', 'envlocal']);

    const trackedEnvFiles = execFileSync(
      'git',
      ['ls-files', '.env.local', '.env', 'envlocal'],
      {
        cwd: repoRoot,
        encoding: 'utf8',
      },
    ).trim();
    expect(trackedEnvFiles).toBe('');

    // If a live key is configured locally, verify it never appears in any git-tracked/untracked source file OR built dist/ bundle
    const liveKey = resolveGeminiApiKey();
    if (liveKey) {
      const candidateFiles = execFileSync(
        'git',
        ['ls-files', '--cached', '--others', '--exclude-standard'],
        {
          cwd: repoRoot,
          encoding: 'utf8',
        },
      )
        .split(/\r?\n/)
        .map((f) => f.trim())
        .filter(Boolean);

      expect(candidateFiles).not.toContain('.env.local');
      expect(candidateFiles).not.toContain('envlocal');

      const forbiddenClientEnvName = ['VITE', 'GEMINI_API_KEY'].join('_');
      for (const relPath of candidateFiles) {
        const fullPath = path.join(repoRoot, relPath);
        const stat = fs.statSync(fullPath, { throwIfNoEntry: false });
        if (!stat || !stat.isFile() || stat.size > 2_000_000) continue;
        const content = fs.readFileSync(fullPath, 'utf8');
        expect(
          content.includes(liveKey),
          `API key must never appear in ${relPath}`,
        ).toBe(false);
        expect(
          content.includes(forbiddenClientEnvName),
          `${forbiddenClientEnvName} must never appear in ${relPath}`,
        ).toBe(false);
      }

      // Also scan production dist/ directory if present so client bundles are verified leak-free
      const distDir = path.join(repoRoot, 'dist');
      if (fs.existsSync(distDir)) {
        const walkDir = (dir: string): string[] => {
          const out: string[] = [];
          for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, ent.name);
            if (ent.isDirectory()) out.push(...walkDir(p));
            else if (ent.isFile()) out.push(p);
          }
          return out;
        };
        for (const distFile of walkDir(distDir)) {
          const rawBuf = fs.readFileSync(distFile);
          expect(
            rawBuf.includes(Buffer.from(liveKey, 'utf8')),
            `API key must never leak into dist artifact ${path.relative(repoRoot, distFile)}`,
          ).toBe(false);
        }
      }
    }
  });
});

const shouldRunLiveGeminiE2e =
  process.env.RUN_LIVE_GEMINI_E2E === '1' && Boolean(resolveGeminiApiKey());

describe.runIf(shouldRunLiveGeminiE2e)(
  'Live Upstream Gemini 4 Hydrogen Multi-Turn Tool-Calling End-to-End',
  () => {
    it(
      'executes stateful 3-turn planning, queue routing, swap-offer acceptance, and 5-person capacity protection via live Gemini 4 Hydrogen',
      async () => {
        const baseNowMs = Date.now();
        const initial = createDefaultLiveFestivalState(baseNowMs, {
          forceAnchorMinutes: 1145, // 19:05 festival prime time
        });
        const repo = new InMemoryCasFestivalRepository({
          initialState: initial,
        });

        // Turn 1: Natural Romanian itinerary -> update_crew_plan + book_session_or_join_standby
        const turn1 = await runFestivalAgentTurn({
          repository: repo,
          crewId: 'crew_live_e2e',
          message:
            'Suntem 4 prieteni la Side Stage până la 19:30, vrem Video Booth și apoi Travis Wave pe Main Stage cu 15 min înainte.',
          nowMs: baseNowMs + 100,
        });

        expect(turn1.fallbackUsed).toBe(false);
        expect(GEMINI_LIVE_MODELS).toContain(turn1.modelUsed);
        expect(turn1.interactionId).toBeTruthy();
        expect(turn1.replyText.length).toBeGreaterThan(15);

        const crewAfterT1 = turn1.snapshot.crews.crew_live_e2e;
        expect(crewAfterT1.groupSize).toBe(4);
        expect(crewAfterT1.bufferMinutes).toBe(15);
        expect(crewAfterT1.boundOriginSetId).toBe('nova-k-bassline');
        expect(crewAfterT1.targetNextSetId).toBe('travis-wave');
        expect(crewAfterT1.geminiInteractionId).toBe(turn1.interactionId);
        expect(
          turn1.toolCallsExecuted.some((t) => t.name === 'update_crew_plan' && t.ok),
        ).toBe(true);
        expect(
          turn1.toolCallsExecuted.some(
            (t) => t.name === 'book_session_or_join_standby' && t.ok,
          ),
        ).toBe(true);
        expect(
          Object.values(turn1.snapshot.standbyRequests).some(
            (r) =>
              r.crewId === 'crew_live_e2e' &&
              r.equivalenceGroup === 'video-booth' &&
              r.status === 'WAITING',
          ),
        ).toBe(true);
        expect(turn1.uiDirectives.activeTab).toBe('map');

        // Staff frees West 19:20 -> triggers 1-hop cross-booth swap escrow; ambient Crew Plaza auto-accepts at +5s
        await repo.executeCommand(
          {
            type: 'CANCEL_BOOKING',
            bookingId: 'bk_seed_west_1920',
            asStaff: true,
          },
          baseNowMs + 1_000,
        );
        await repo.getSnapshot(baseNowMs + 6_500);

        // Turn 2: Fan accepts the pending swap offer in natural language -> respond_to_swap_offer
        const turn2 = await runFestivalAgentTurn({
          repository: repo,
          crewId: 'crew_live_e2e',
          message: 'Acceptăm locul propus!',
          nowMs: baseNowMs + 7_000,
        });

        expect(turn2.fallbackUsed).toBe(false);
        expect(GEMINI_LIVE_MODELS).toContain(turn2.modelUsed);
        expect(turn2.interactionId).toBeTruthy();
        expect(turn2.interactionId).not.toBe(turn1.interactionId);
        expect(
          turn2.toolCallsExecuted.some(
            (t) => t.name === 'respond_to_swap_offer' && t.ok,
          ),
        ).toBe(true);

        const confirmedBooking = Object.values(turn2.snapshot.bookings).find(
          (b) => b.crewId === 'crew_live_e2e' && b.status === 'CONFIRMED',
        );
        expect(confirmedBooking).toBeDefined();
        expect(confirmedBooking?.venueId).toBe('music-video-booth-east');
        expect(confirmedBooking?.partySize).toBe(4);

        // Turn 3: Stateful follow-up via previous_interaction_id without repeating group size or concerts
        const turn3 = await runFestivalAgentTurn({
          repository: repo,
          crewId: 'crew_live_e2e',
          message:
            'Până la tura noastră de la cabină, vrem și o toaletă rapidă pe traseu.',
          nowMs: baseNowMs + 7_500,
        });

        expect(turn3.fallbackUsed).toBe(false);
        expect(GEMINI_LIVE_MODELS).toContain(turn3.modelUsed);
        expect(turn3.interactionId).toBeTruthy();
        expect(turn3.interactionId).not.toBe(turn2.interactionId);
        expect(
          turn3.toolCallsExecuted.some(
            (t) => t.name === 'create_queue_route' && t.ok,
          ),
        ).toBe(true);

        const activeFlowPass = Object.values(turn3.snapshot.flowPasses).find(
          (fp) => fp.crewId === 'crew_live_e2e' && fp.status === 'ACTIVE',
        );
        expect(activeFlowPass).toBeDefined();
        expect(activeFlowPass?.partySize).toBe(4);
        expect(activeFlowPass?.originAnchorId).toBe('Side Stage');
        expect(activeFlowPass?.nextStage).toBe('Main Stage');
        expect(activeFlowPass?.usableBudgetMinutes).toBe(45);

        // Edge case 1: 5-person group requesting 4-seat Video Booth is never split and receives larger-venue guidance
        const turnFive = await runFestivalAgentTurn({
          repository: repo,
          crewId: 'crew_live_five',
          message: 'Suntem 5 persoane și vrem să rezervăm la Video Booth acum.',
          nowMs: baseNowMs + 8_000,
        });

        expect(turnFive.fallbackUsed).toBe(false);
        expect(GEMINI_LIVE_MODELS).toContain(turnFive.modelUsed);
        expect(turnFive.snapshot.crews.crew_live_five.groupSize).toBe(5);
        expect(
          Object.values(turnFive.snapshot.bookings).some(
            (b) =>
              b.crewId === 'crew_live_five' &&
              b.venueId.startsWith('music-video-booth'),
          ),
        ).toBe(false);
        expect(turnFive.replyText).toMatch(/VR|Wheel|Roat/i);

        // Edge case 2: English natural-language booking replies in English (not Romanian!) and books VR Laser Arena
        const turnEnglish = await runFestivalAgentTurn({
          repository: repo,
          crewId: 'crew_live_english',
          message:
            'We are 3 friends in Plaza Central, we want to book VR Laser Arena before Luna Noir with a 15 minute buffer.',
          nowMs: baseNowMs + 8_500,
        });

        expect(turnEnglish.fallbackUsed).toBe(false);
        expect(GEMINI_LIVE_MODELS).toContain(turnEnglish.modelUsed);
        expect(turnEnglish.snapshot.crews.crew_live_english.groupSize).toBe(3);
        expect(
          Object.values(turnEnglish.snapshot.bookings).some(
            (b) =>
              b.crewId === 'crew_live_english' &&
              b.venueId === 'vr-laser-arena' &&
              b.partySize === 3 &&
              b.status === 'CONFIRMED',
          ),
        ).toBe(true);
        // Must respond in English without drifting into Romanian verbs
        expect(turnEnglish.replyText).toMatch(
          /\b(booked|confirmed|reserved|arena|map|ready|friends|people|slot|for)\b/i,
        );
        expect(turnEnglish.replyText).not.toMatch(
          /\b(aveți|v-am|rezervarea|grupul|persoane|pregătit)\b/i,
        );

        // Edge case 3: Input validation & live 200 execution on Vercel serverless /api/agent Web Request handler
        const badReqRes = await postVercelAgentHandler(
          new Request('http://localhost/api/agent', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: 'Salut' }),
          }),
        );
        expect(badReqRes.status).toBe(400);

        const okVercelRes = await postVercelAgentHandler(
          new Request('http://localhost/api/agent', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              crewId: 'crew_vercel_handler',
              message: '',
            }),
          }),
        );
        expect(okVercelRes.status).toBe(200);
        const okVercelJson = (await okVercelRes.json()) as {
          snapshot: { opsConfig: { geminiConfigured: boolean } };
        };
        expect(okVercelJson.snapshot.opsConfig.geminiConfigured).toBe(true);
      },
      120_000,
    );
  },
);
