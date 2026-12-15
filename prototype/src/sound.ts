/**
 * SND-1 — синтезированные звуки интерфейса: «тёмный космос + космическая опера».
 *
 * Залпы обороны используют записи в общем микшере. Звуки интерфейса — патчи для WebAudio-синта
 * (осцилляторы + шум → ловпасс → огибающая → общее «космическое» эхо). Патчи —
 * чистые данные, и именно их держат тесты: «ненавязчивость» здесь не вкус, а
 * инварианты (короткие длительности, потолок громкости, мягкие атаки без щелчков).
 *
 * Эстетика в трёх решениях:
 * - «тёмный космос» — ловпасс-фильтры со срезом вниз (тембры без верха), суб-тени
 *   на октаву-две ниже основного тона, длинное тёмное эхо (две ленты задержки с
 *   обратной связью через ловпасс — космос без импульсных откликов);
 * - «космическая опера» — интервалы чистых квинт, расстроенные (±центы) двойные
 *   голоса как маленький хор, медленные атаки падов на больших моментах;
 * - «консоль» — сами жесты короткие: блип с глиссандо вниз на тап, обратный блип
 *   на закрытие, диссонирующая малая секунда на отказ.
 *
 * Звук — украшение: ЛЮБАЯ ошибка WebAudio глушится молча (это не игровое правило,
 * fail-secure тут не применим — падение синта не должно уронить интерфейс).
 * AudioContext создаётся лениво при первом play() — тот всегда происходит внутри
 * пользовательского жеста (клик), что удовлетворяет autoplay-политике браузеров.
 */

// REFM-16: правила хранения настройки (умолчание при отсутствии ключа, диапазон,
// молчаливый провал записи) живут в одном месте — здесь только СВОИ ключи и умолчания.
import { readBool, readNum, writeBool, writeRaw, type PrefStore } from './prefs';

import { bindAudioLoop, bindHubPlaylist } from './hubMusic';
import defenseClips from '../assets/defense-audio.json';
export type DefenseSound = keyof typeof defenseClips;
type UiSound = 'tap' | 'close' | 'error' | 'send' | 'radar' | 'start';
export type SoundId = DefenseSound | UiSound;

function isDefenseSound(id: SoundId): id is DefenseSound {
  return Object.prototype.hasOwnProperty.call(defenseClips, id);
}

export interface SoundVoice {
  /** Форма волны; 'noise' — белый шум (шорох/выдох консоли). */
  wave: 'sine' | 'triangle' | 'sawtooth' | 'noise';
  /** Начальная частота, Гц. Для noise поля частоты не используются. */
  f0: number;
  /** Конечная частота глиссандо (нет — тон ровный). */
  f1?: number;
  /** Расстройка «хора»: два осциллятора ±cents вместо одного. */
  detune?: number;
  /** Пиковая громкость голоса, 0..1 (до мастера и общего трима). */
  gain: number;
  /** Атака, сек — не короче 2 мс, иначе щелчок. */
  attack: number;
  /** Спад до тишины, сек. */
  decay: number;
  /** Задержка старта, сек — арпеджио и ступени фанфары. */
  at?: number;
  /** Срез ловпасса, Гц (тёмный тембр); lp1 — куда срез уезжает за время звука. */
  lp?: number;
  lp1?: number;
}

export interface SoundPatch {
  voices: SoundVoice[];
  /** Посыл в космическое эхо, 0..1. */
  echo: number;
}

/** Минимальный зазор между повторами одного звука, сек — очередь одинаковых
 *  тапов не должна сливаться в трель. */
export const SOUND_MIN_GAP: Record<SoundId, number> = {
  tap: 0.045,
  close: 0.12,
  error: 0.25,
  send: 0.4,
  // Развёртка красит контакты пачками: за один кадр рука может пересечь несколько
  // целей, а полный оборот занимает ~10 с. Зазор держит из этого редкую капель, а не
  // трель — и он ЕДИНСТВЕННОЕ, что стоит между «радар работает» и «радар бесит».
  radar: 0.5,
  start: 1.0,
  flakBurst: 0.30,
  interceptorLaunch: 0.36,
  interceptorHit: 0.42,
};

export const SOUND_PATCHES: Record<UiSound, SoundPatch> = {
  // Консольный блип: короткое глиссандо вниз + суб-тень октавами ниже.
  tap: {
    echo: 0.16,
    voices: [
      { wave: 'sine', f0: 880, f1: 587, gain: 0.15, attack: 0.004, decay: 0.07, lp: 2400 },
      { wave: 'triangle', f0: 220, f1: 185, gain: 0.05, attack: 0.006, decay: 0.09, lp: 900 },
    ],
  },
  // Закрытие: обратный блип вниз + короткий шорох-выдох.
  close: {
    echo: 0.2,
    voices: [
      { wave: 'sine', f0: 523, f1: 330, gain: 0.12, attack: 0.005, decay: 0.09, lp: 1800 },
      { wave: 'noise', f0: 0, gain: 0.045, attack: 0.004, decay: 0.12, lp: 1200, lp1: 320 },
    ],
  },
  // Отказ: малая секунда (биения двух пил) в тёмном фильтре + суб-удар.
  error: {
    echo: 0.28,
    voices: [
      { wave: 'sawtooth', f0: 196, f1: 174, gain: 0.08, attack: 0.006, decay: 0.22, lp: 750 },
      { wave: 'sawtooth', f0: 208, gain: 0.06, attack: 0.006, decay: 0.2, lp: 750 },
      { wave: 'sine', f0: 55, f1: 41, gain: 0.11, attack: 0.003, decay: 0.18 },
    ],
  },
  // «Приказ ушёл»: восходящее арпеджио чистых квинт поверх тёмного пада — тихая
  // помпезность: план флота это событие, но не победа.
  send: {
    echo: 0.42,
    voices: [
      { wave: 'triangle', f0: 220, gain: 0.1, attack: 0.008, decay: 0.3, lp: 2000 },
      { wave: 'triangle', f0: 330, gain: 0.09, attack: 0.008, decay: 0.35, lp: 2000, at: 0.07 },
      { wave: 'triangle', f0: 440, gain: 0.08, attack: 0.01, decay: 0.5, lp: 2200, at: 0.14 },
      { wave: 'sawtooth', f0: 110, detune: 8, gain: 0.05, attack: 0.18, decay: 0.9, lp: 620 },
      { wave: 'sawtooth', f0: 165, detune: 8, gain: 0.04, attack: 0.22, decay: 0.85, lp: 620 },
    ],
  },
  // Засечка развёртки: гидролокаторный пинг — чистый тон с еле слышным сползанием
  // вниз и тень октавой ниже. Самый громкий эхо-посыл в каталоге и при этом самый
  // тихий пик: сам щелчок почти не слышен, слышен ХВОСТ, уходящий в пустоту. Это
  // единственный звук, который игрок не вызывал сам — поэтому он должен читаться как
  // фон приборной панели, а не как уведомление.
  radar: {
    echo: 0.5,
    voices: [
      { wave: 'sine', f0: 1244, f1: 1174, gain: 0.07, attack: 0.004, decay: 0.16, lp: 3200 },
      { wave: 'sine', f0: 622, gain: 0.03, attack: 0.006, decay: 0.2, lp: 1400 },
    ],
  },
  // Старт матча: стек квинт со ступенчатыми атаками над суб-тоном — фанфара,
  // прижатая фильтрами до полушёпота.
  start: {
    echo: 0.5,
    voices: [
      { wave: 'sine', f0: 55, gain: 0.12, attack: 0.3, decay: 1.4 },
      { wave: 'sawtooth', f0: 110, detune: 6, gain: 0.05, attack: 0.25, decay: 1.3, lp: 500 },
      { wave: 'sawtooth', f0: 164.8, detune: 6, gain: 0.045, attack: 0.25, decay: 1.2, lp: 560, at: 0.15 },
      { wave: 'triangle', f0: 220, gain: 0.065, attack: 0.12, decay: 1.0, lp: 1200, at: 0.35 },
      { wave: 'triangle', f0: 329.6, gain: 0.055, attack: 0.1, decay: 0.9, lp: 1400, at: 0.55 },
      { wave: 'sine', f0: 440, f1: 444, gain: 0.03, attack: 0.3, decay: 0.8, at: 0.8 },
    ],
  },
};

/** Полная длительность патча, сек (для тестов «короткое — короткое»). */
export function patchDuration(p: SoundPatch): number {
  let end = 0;
  for (const v of p.voices) end = Math.max(end, (v.at ?? 0) + v.attack + v.decay);
  return end;
}

/** Сумма пиковых громкостей голосов — грубый потолок «ненавязчивости». */
export function patchPeakBudget(p: SoundPatch): number {
  return p.voices.reduce((a, v) => a + v.gain, 0);
}

// ---------------------------------------------------------------------------

export interface SoundApi {
  lessonAmbience?(active: boolean): void;
  showHubMusic?(visible: boolean): void;
  setBlackHoleFocus(focus: number): void;
  play(id: SoundId): void;
  musicEnabled(): boolean;
  setMusicEnabled(on: boolean): void;
  effectsEnabled(): boolean;
  setEffectsEnabled(on: boolean): void;
  enabled(): boolean;
  setEnabled(on: boolean): void;
  /** Громкость 0..1 (поверх встроенного трима −8 дБ). */
  volume(): number;
  setVolume(v: number): void;
  musicVolume(): number;
  setMusicVolume(v: number): void;
  /**
   * Пауза ПЛОЩАДКИ — не то же, что выключенный звук (требование Яндекс Игр 1.3: при
   * потере фокуса звук обязан замолкнуть, допустимы две секунды).
   *
   * ⚠️ Отличие от {@link SoundApi.setEnabled} принципиальное, а не стилистическое:
   * `setEnabled` — это выбор ИГРОКА, он пишется в стор и переживает перезагрузку.
   * Пауза же приходит извне (реклама, сворачивание вкладки) и обязана исчезнуть без
   * следа. Свести их в одно значило бы вернуть игрока после ролика в тишину, которую
   * он не просил и которую пришлось бы чинить руками в настройках.
   */
  setPaused(on: boolean): void;
}

// Префикс проекта для настроек — void.* (vd.* носит только dev-флаг).
const STORE_ON = 'void.snd';
const EFFECTS_VOL = 'void.sfxVol';
const MUSIC_VOL = 'void.musicVol';
/** Общий трим: даже на полной громкости звуки сидят под интерфейсом, не поверх. */
const MASTER_TRIM = 0.4;

type Store = PrefStore;

/** Собрать синт. `store` инжектится ради тестов (в Node нет ни localStorage, ни
 *  AudioContext — сам синт при их отсутствии молча выключен, настройки работают). */
export function initSound(
  store: Store | null,
  audio: HTMLAudioElement | null = null,
  holeAudio: HTMLAudioElement | null = null,
  starMedia: readonly HTMLAudioElement[] = [],
): SoundApi & { setStarFocus(type: string, level: number): void } {
  let on = readBool(STORE_ON, true, store); // по умолчанию ВКЛ — но тихо
  let musicOn = readBool('void.musicOn', true, store);
  let effectsOn = readBool('void.effectsOn', true, store);
  const previousVolume = readNum('void.sndVol', 0.7, 0, 1, store);
  let vol = readNum(EFFECTS_VOL, previousVolume, 0, 1, store);
  let musicVol = readNum(MUSIC_VOL, previousVolume, 0, 1, store);
  let holeFocus = 0;

  /** Пауза площадки: живёт ТОЛЬКО в памяти — в стор не пишется (см. `setPaused`). */
  let paused = false;
  const music = typeof audio?.play === 'function'
    ? bindHubPlaylist(audio, () => on && musicOn && !paused ? musicVol * MASTER_TRIM : 0, store) : undefined;
  const hole = typeof holeAudio?.play === 'function'
    ? bindAudioLoop(holeAudio, () => on && effectsOn && !paused ? holeFocus * vol * MASTER_TRIM : 0) : undefined;
  const stars = new Map(starMedia.map(media => {
    const channel = { level: 0, loop: bindAudioLoop(media, (): number => on && effectsOn && !paused ? channel.level * vol * MASTER_TRIM : 0) };
    return [media.dataset.star!, channel] as const;
  }));
  function syncAmbience(): void {
    hole?.sync();
    for (const channel of stars.values()) channel.loop.sync();
  }
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let echoIn: GainNode | null = null;
  let noiseBuf: AudioBuffer | null = null;
  let dead = false; // среда без WebAudio — навсегда молчим, не пробуя снова
  const lastAt = new Map<SoundId, number>();
  const recordings = new Map<DefenseSound, AudioBuffer>();

  function ensure(): boolean {
    // `paused` здесь наравне с `dead` и `!on`, и это не перестраховка: ниже стоит
    // «приостановленный контекст — возобновить», и без этой проверки ЛЮБОЙ звук во
    // время рекламы или свёрнутой вкладки включал бы синт обратно. Требование 1.3
    // нарушалось бы первым же тапом, а не забытым вызовом.
    if (dead || !on || paused) return false;
    if (ctx) {
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
      return true;
    }
    try {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = effectsOn ? vol * MASTER_TRIM : 0;
      master.connect(ctx.destination);
      // «Космос»: две ленты задержки с обратной связью, каждая через тёмный
      // ловпасс — длинный неровный хвост без импульсного отклика.
      echoIn = ctx.createGain();
      for (const [dt, fb] of [
        [0.17, 0.34],
        [0.29, 0.27],
      ] as const) {
        const delay = ctx.createDelay(1);
        delay.delayTime.value = dt;
        const back = ctx.createGain();
        back.gain.value = fb;
        const dark = ctx.createBiquadFilter();
        dark.type = 'lowpass';
        dark.frequency.value = 1100;
        echoIn.connect(delay);
        delay.connect(dark);
        dark.connect(back);
        back.connect(delay);
        dark.connect(master);
      }
      const len = ctx.sampleRate;
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
      return true;
    } catch {
      dead = true; // без WebAudio интерфейс живёт как жил — просто беззвучно
      ctx = null;
      return false;
    }
  }

  // Short PCM recordings are decoded on first use. No network or asynchronous
  // decoder sits between the map event and its transient.
  function playRecording(id: DefenseSound, context: AudioContext, output: GainNode): void {
    let buffer = recordings.get(id);
    if (!buffer) {
      const pcm = atob(defenseClips[id]);
      buffer = context.createBuffer(1, pcm.length / 2, 24000);
      const channel = buffer.getChannelData(0);
      for (let i = 0; i < channel.length; i++) {
        const word = pcm.charCodeAt(2 * i) | (pcm.charCodeAt(2 * i + 1) << 8);
        channel[i] = (word >= 32768 ? word - 65536 : word) / 32768;
      }
      recordings.set(id, buffer);
    }
    const shot = context.createBufferSource();
    shot.buffer = buffer;
    shot.connect(output);
    shot.start(context.currentTime);
  }

  function voiceSource(v: SoundVoice, t0: number, cents: number): AudioScheduledSourceNode {
    if (v.wave === 'noise') {
      const src = ctx!.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      return src;
    }
    const osc = ctx!.createOscillator();
    osc.type = v.wave;
    osc.detune.value = cents;
    osc.frequency.setValueAtTime(Math.max(1, v.f0), t0);
    if (v.f1 !== undefined)
      osc.frequency.exponentialRampToValueAtTime(Math.max(1, v.f1), t0 + v.attack + v.decay);
    return osc;
  }

  function spawn(v: SoundVoice, when: number, echo: number): void {
    const t0 = when + (v.at ?? 0);
    const tEnd = t0 + v.attack + v.decay;
    // Расстройка = маленький хор: два голоса ±cents, каждый вполсилы.
    const spread = v.detune ? [-v.detune, v.detune] : [0];
    for (const cents of spread) {
      const src = voiceSource(v, t0, cents);
      const flt = ctx!.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(v.lp ?? 8000, t0);
      if (v.lp1 !== undefined) flt.frequency.exponentialRampToValueAtTime(Math.max(40, v.lp1), tEnd);
      const env = ctx!.createGain();
      const peak = v.gain / spread.length;
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(peak, t0 + v.attack);
      env.gain.exponentialRampToValueAtTime(0.0001, tEnd);
      src.connect(flt);
      flt.connect(env);
      env.connect(master!);
      if (echo > 0) {
        const wet = ctx!.createGain();
        wet.gain.value = echo;
        env.connect(wet);
        wet.connect(echoIn!);
      }
      src.start(t0);
      src.stop(tEnd + 0.06);
    }
  }

  let inLesson = false;
  let bed: { gain: GainNode; voices: OscillatorNode[] } | null = null;
  return {
    showHubMusic: music?.show,
    setStarFocus(type, level) {
      const channel = stars.get(type);
      if (!channel || channel.level === level) return;
      channel.level = level;
      channel.loop.show(level > 0);
    },
    setBlackHoleFocus(value) {
      if (value === holeFocus) return;
      holeFocus = value;
      hole?.show(value > 0);
    },
    lessonAmbience(active) {
      inLesson = active;
      if (!active) {
        if (!bed || !ctx) return;
        const { gain, voices } = bed;
        bed = null;
        gain.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
        for (const voice of voices) voice.stop(ctx.currentTime + 0.4);
        voices[0]!.onended = () => gain.disconnect();
        return;
      }
      if (bed || !ensure() || !ctx || !master) return;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(master);
      const voices = [73.42, 110, 146.96].map(frequency => {
        const oscillator = ctx!.createOscillator();
        oscillator.frequency.value = frequency;
        oscillator.connect(gain);
        oscillator.start();
        return oscillator;
      });
      gain.gain.setTargetAtTime(0.04 * readNum('void.lessonAmbience', 45, 0, 100, store) / 100, ctx.currentTime, 1.2);
      bed = { gain, voices };
    },
    play(id) {
      if (inLesson && id === 'tap') return;
      try {
        // Combat is automatic. A locked context could queue a whole battle for the next tap.
        const recorded = isDefenseSound(id);
        if (recorded && ctx?.state !== 'running') return;
        if (!ensure()) return;
        const now = ctx!.currentTime;
        const prev = lastAt.get(id) ?? -1;
        if (now - prev < SOUND_MIN_GAP[id]) return;
        lastAt.set(id, now);
        if (recorded) return playRecording(id, ctx!, master!);
        const p = SOUND_PATCHES[id];
        for (const v of p.voices) spawn(v, now, p.echo);
      } catch {
        /* звук — украшение: любой сбой синта молча игнорируется */
      }
    },
    musicEnabled: () => musicOn,
    setMusicEnabled(next) {
      musicOn = next;
      writeBool('void.musicOn', next, store);
      music?.sync();
    },
    effectsEnabled: () => effectsOn,
    setEffectsEnabled(next) {
      effectsOn = next;
      writeBool('void.effectsOn', next, store);
      syncAmbience();
      if (master) master.gain.value = effectsOn ? vol * MASTER_TRIM : 0;
    },
    enabled: () => on,
    setEnabled(next) {
      on = next;
      music?.sync();
      syncAmbience();
      writeBool(STORE_ON, next, store);
      if (!next && ctx) void ctx.suspend().catch(() => {});
    },
    volume: () => vol,
    setVolume(v) {
      vol = Math.max(0, Math.min(1, v));
      syncAmbience();
      writeRaw(EFFECTS_VOL, String(vol), store);
      if (master) master.gain.value = effectsOn ? vol * MASTER_TRIM : 0;
    },
    musicVolume: () => musicVol,
    setMusicVolume(v) {
      musicVol = Math.max(0, Math.min(1, v));
      music?.sync();
      writeRaw(MUSIC_VOL, String(musicVol), store);
    },
    setPaused(next) {
      if (next === paused) return;
      paused = next;
      music?.sync();
      syncAmbience();
      // Контекст трогаем, только если он уже есть: синт создаётся лениво при первом
      // play(), и поднимать его РАДИ ПАУЗЫ было бы ровно наоборот.
      if (!ctx) return;
      if (next) void ctx.suspend().catch(() => {});
      // Снятие паузы не включает звук, который выключил сам игрок: возобновляем
      // контекст, только если он ему нужен. Иначе следующий play() сделает это сам.
      else if (on) void ctx.resume().catch(() => {});
    },
  };
}
