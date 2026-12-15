#!/usr/bin/env node
/* global window, document, localStorage */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { instrumentedGame, launchBrowser, serve, waitForApp } from './harnessKit.mjs';
const host = await serve(
  await instrumentedGame(`
import { getPlatform as __tutorialPlatform } from './platform/host';
window.__tutorialEvents = [];
window.__captureTutorial = () => {
  const analytics = __tutorialPlatform().analytics;
  const emit = analytics.emit.bind(analytics);
  analytics.emit = (event, props) => {
    if (event === 'onboarding_step') window.__tutorialEvents.push(props);
    emit(event, props);
  };
};
const trainingUiTest = () => trainingTourUi({world:()=>s,me:()=>ME,mobile:MOBILE,
  expanded:()=>mobileHud.expanded(selPlanet ? 'planet:'+selPlanet : 'fleet:'+selFleet),collapse:()=>mobileHud.collapse(),
  render:()=>{invalidatePanel();renderPanel();updateMobileHud();}});
window.__trainingTest = {
  advance: hours => apply(advance(s,s.time+hours*3600000)),
  facts: () => ({state:s,selected:selFleet,selectedWorld:selPlanet,aiming:trainingUiTest().intent('move'),pickedTarget:trainingUiTest().intent('picked:target'),paused:!!activeTour?.holdsClock,
    rewards:{research:sectorProgress.research,warrants:sectorProgress.warrants,sovereigns:sectorProgress.sovereigns,
      nextAttempt:sectorProgress.nextAttempt,settledThrough:sectorProgress.settledThrough}}),
  current: () => {
    const id=document.querySelector('#spotlight')?.dataset.step;
    const steps=buildTrainingTour({world:()=>s,me:ME,data,baseline:trainingBaseline(s,ME,data),ui:trainingUiTest()});
    const step=steps.find(x=>x.id===id);
    return step ? {id,target:step.selector?.()??step.target,anchor:!!step.anchor,clock:step.holdClock} : null;
  },
};`),
);
const browser = await launchBrowser();
mkdirSync('/tmp/sz-training', { recursive: true });
try {
  for (const mode of process.argv.includes('--desktop')
    ? ['desktop']
    : process.argv.includes('--phone')
      ? ['phone']
      : ['desktop', 'phone']) {
    const page = await browser.newPage(
      mode === 'phone'
        ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
        : { viewport: { width: 1280, height: 800 } },
    );
    page.setDefaultTimeout(30000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await page.goto(host.url);
      await waitForApp(page, { timeout: 30000 });
      await page.evaluate(() => window.__captureTutorial());
      // Opaque snapshots prove the lesson never writes over the campaign or solo slot.
      const saved = await page.evaluate(() => {
        const slots = ['void.solo.v1', 'void.run.v1', 'void.run.portable.v1'];
        const values = Object.fromEntries(slots.map((k) => [k, JSON.stringify({ preserve: k })]));
        for (const [k, v] of Object.entries(values)) localStorage.setItem(k, v);
        return values;
      });
      const rewards = (await page.evaluate(() => window.__trainingTest.facts())).rewards;
      await page.locator('#sz-training').click();
      await page.locator('#comic-next').click();
      await page.locator('#comic').waitFor({ state: 'hidden' });
      await page.locator('#maploading').waitFor({ state: 'hidden' });
      await page.locator('#spotlight').waitFor({ state: 'visible' });
      // Finding a control pauses training. Folding releases it; reopening restores it.
      await page.waitForFunction(() => window.__trainingTest.facts().paused === true);
      await page.locator('.sl-fold').click();
      assert.equal((await page.evaluate(() => window.__trainingTest.facts())).paused, false);
      await page.locator('#spotlight-chip').click();
      await page.waitForFunction(() => window.__trainingTest.facts().paused === true);
      const pausedAt = (await page.evaluate(() => window.__trainingTest.facts())).state.time;
      await page.waitForTimeout(250);
      assert.equal((await page.evaluate(() => window.__trainingTest.facts())).state.time, pausedAt);
      let previous = '';
      let repeated = 0;
      for (let guard = 0; guard < 700; guard++) {
        const facts = await page.evaluate(() => window.__trainingTest.facts());
        if (facts.state.match.status === 'ended') {
          assert.equal(facts.state.match.winner, 'p1');
          break;
        }
        const step = await page.evaluate(() => window.__trainingTest.current());
        assert.ok(step, 'guide must remain active');
        if (step.id !== previous) {
          console.log(mode, step.id);
          previous = step.id;
          repeated = 0;
        } else repeated++;
        assert.ok(repeated < 60, `stuck at ${step.id}`);
        if (
          step.id.endsWith('-fleet') ||
          ['prep.fleet', 'fleet.select', 'carrier.select'].includes(step.id) ||
          step.anchor
        ) {
          if (repeated === 0 && (await page.locator('.sl-reveal').isVisible())) {
            await page.locator('.sl-reveal').click();
            // Show may select a world/fleet and satisfy this step immediately.
            // Never act on the previous step's target after that transition.
            await page.waitForTimeout(180);
            if ((await page.evaluate(() => window.__trainingTest.current()))?.id !== step.id)
              continue;
          }
        }
        if (repeated === 0 && (step.id === 'expand.landed' || step.id === 'assault.outpost')) {
          const expand = step.id === 'expand.landed';
          const planet = expand ? 'neutral' : 'outpost';
          const landing = Object.values(facts.state.fleets).find(fleet => fleet.assaultLanding?.planetId === planet);
          assert.ok(landing);
          assert.equal(facts.paused, false);
          assert.equal(facts.selected, null);
          await page.locator(mode === 'phone' ? '#mobile-sheet' : '#holo-selection-window').waitFor({ state: 'hidden' });
          if (expand) {
            assert.equal(landing.id, 'p1_2');
            await page.waitForFunction(() => window.__trainingTest.facts().state.planets.neutral.owner === 'p1',
              undefined, { timeout: 90000 });
            continue;
          }
        }
        let tapped = false;
        const control = step.target
          ? page.locator(step.target).filter({ visible: true }).first()
          : null;
        if (
          control &&
          (await control.count()) &&
          (await control.isEnabled()) &&
          step.id !== 'research.grid'
        ) {
          // Шаг на часах (ремонт у дока и т. п.) может кончиться сам, пока робот целится: пузырь
          // следующего шага ложится на старую цель, и нажатие ждало бы её все 30 секунд. Короткая
          // попытка; не вышло — если шаг уже сменился, цикл просто читает новый, иначе жмём ещё раз
          // с прежним терпением.
          const act = (timeout) =>
            mode === 'phone' ? control.tap({ timeout }) : control.click({ timeout });
          // A moving clock can change the step (repair) or its target (the next
          // recruit batch). Re-read both between real taps instead of waiting
          // on a control now covered by the next step's hint.
          for (let attempt = 0; attempt < 6; attempt++) {
            try {
              await act(5000);
              tapped = true;
              break;
            } catch (error) {
              const now = await page.evaluate(() => window.__trainingTest.current());
              if (now?.id !== step.id || now.target !== step.target) break;
              if (attempt === 5) throw error;
            }
          }
          if (!tapped) continue;
        } else if (step.anchor && step.clock) {
          const rect = await page.locator('.sl-ring').boundingBox();
          assert.ok(rect, `missing ring: ${step.id}`);
          if (mode === 'phone')
            await page.touchscreen.tap(rect.x + rect.width / 2, rect.y + rect.height / 2);
          else await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
          tapped = true;
        } else if (!step.clock) {
          // «Итог» ждёт объявленную контратаку (TRN-3): 25 игровых часов отсчёта и бой о
          // форт поста — мелкий шаг упёрся бы в предел повторов.
          await page.evaluate(
            (hours) => window.__trainingTest.advance(hours),
            step.id.endsWith('bombard-wait') ? 0.1 : step.id === 'finale.result' ? 2 : 0.25,
          );
        } else {
          // A state step can change before the command panel has repainted. Wait
          // for that real control (or the next step), but still fail if it is absent.
          await page
            .waitForFunction(
              ({ id, target }) =>
                document.querySelector('#spotlight')?.dataset.step !== id ||
                (target &&
                  [...document.querySelectorAll(target)].some(
                    (e) =>
                      e.getBoundingClientRect().width > 0 &&
                      e.getBoundingClientRect().height > 0 &&
                      !e.disabled,
                  )),
              { id: step.id, target: step.target },
              { timeout: 3000 },
            )
            .catch(() => {
              throw new Error(`missing control: ${step.id} ${step.target}`);
            });
          continue;
        }
        // Map taps need the same frame handoff as button taps. Otherwise a slow
        // frame can leave the old ring actionable after its condition is already true.
        if (tapped) {
          await page
            .waitForFunction(
              (id) => document.querySelector('#spotlight')?.dataset.step !== id,
              step.id,
              { timeout: 3000 },
            )
            .catch(() => {});
        }
        await page.waitForTimeout(80);
      }
      const facts = await page.evaluate(() => window.__trainingTest.facts());
      assert.equal(facts.state.match.winner, 'p1');
      assert.deepEqual(errors, []);
      await page.screenshot({ path: `/tmp/sz-training/${mode}-complete.png` });
      // Первая победа на полигоне платит стартовый пакет (§14.7) и больше ничего: ни забега,
      // ни Суверенов.
      const won = {
        ...rewards,
        research: rewards.research + 3,
        warrants: rewards.warrants + 20,
      };
      assert.deepEqual(facts.rewards, won, 'training grants exactly its starter pack');
      if (await page.locator('#comic').isVisible()) {
        await page.locator('#comic-next').click();
        await page.locator('#comic').waitFor({ state: 'hidden' });
      }
      await page.locator('[data-es="again"]').click();
      await page.locator('#maploading').waitFor({ state: 'hidden' });
      await page.locator('#spotlight').waitFor({ state: 'visible' });
      const replay = await page.evaluate(() => window.__trainingTest.facts());
      assert.equal(replay.state.match.status, 'ongoing');
      assert.equal(replay.state.planets.target.owner, 'p2');
      assert.deepEqual(replay.rewards, won, 'replay does not pay the pack again');
      await page.locator('.sl-skip').click();
      await page.locator('#spotlight').waitFor({ state: 'hidden' });
      assert.equal((await page.evaluate(() => window.__trainingTest.facts())).paused, false);
      // «Вернуть обучение» поднимает подсказки снова, с начала этапа, где их закрыли.
      await page.locator('#training-resume').click();
      await page.locator('#spotlight').waitFor({ state: 'visible' });
      assert.match((await page.evaluate(() => window.__trainingTest.current()))?.id ?? '', /^prep\./);
      assert.equal(await page.locator('#training-resume').isVisible(), false);
      await page.locator('.sl-skip').click();
      await page.locator('#spotlight').waitFor({ state: 'hidden' });
      await page.locator('#training-resume').waitFor({ state: 'visible' });
      for (const [key, value] of Object.entries(saved))
        assert.equal(
          await page.evaluate((k) => localStorage.getItem(k), key),
          value,
          `preserve ${key}`,
        );
      const observed = await page.evaluate(() => window.__tutorialEvents);
      const tutorial = observed.filter((event) => event.guide === 'sector-zero');
      for (const action of ['started', 'step', 'completed', 'skipped'])
        assert.ok(tutorial.some((event) => event.action === action), 'observed tutorial ' + action);
      assert.ok(tutorial.every((event) => /^[a-f0-9]{32}$/.test(event.attempt)), 'attempt IDs present');
      assert.deepEqual(errors, []);
      console.log(mode, 'all twelve stages, pause/fold, replay/skip/resume, starter pack and save isolation');
    } catch (e) {
      console.error(e);
      await page.screenshot({ path: `/tmp/sz-training/${mode}-failure.png` }).catch(() => {});
      writeFileSync(
        `/tmp/sz-training/${mode}-failure.json`,
        JSON.stringify(
          await page.evaluate(() => ({
            step: window.__trainingTest.current(),
            facts: window.__trainingTest.facts(),
            buttons: [...document.querySelectorAll('button')]
              .filter((e) => e.offsetWidth && e.offsetHeight)
              .map((e) => ({
                text: e.textContent,
                id: e.id,
                data: { ...e.dataset },
                disabled: e.disabled,
              })),
          })),
          null,
          2,
        ),
      );
      throw e;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
  await host.close();
}
