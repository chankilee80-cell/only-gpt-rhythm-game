import React, { useEffect, useMemo, useRef, useState } from "react";

const LANES = [
  { key: "D", code: "KeyD" },
  { key: "F", code: "KeyF" },
  { key: "J", code: "KeyJ" },
  { key: "K", code: "KeyK" },
] as const;

const HIT_LINE_Y = 77;
const DEFAULT_SONG_LENGTH = 24000;

const DIFFICULTY_SETTINGS = {
  veryEasy: { approachTime: 1620, perfect: 108, good: 190, miss: 275 },
  easy: { approachTime: 1460, perfect: 102, good: 178, miss: 262 },
  normal: { approachTime: 1310, perfect: 96, good: 166, miss: 248 },
  hard: { approachTime: 1180, perfect: 90, good: 154, miss: 234 },
  veryHard: { approachTime: 1050, perfect: 84, good: 144, miss: 220 },
  extreme: { approachTime: 920, perfect: 78, good: 132, miss: 205 },
} as const;

type DifficultyKey = keyof typeof DIFFICULTY_SETTINGS;
type ModeKey = "normalMode" | "hardcoreMode" | "onlyPerfectMode";
type SongKey = "gpt1" | "gpt2" | "gpt3" | "gpt4" | "gpt5" | "gpt6";
type JudgeFxLabel = "MISS" | "GOOD" | "PERFECT";
type Phase = "idle" | "countdown" | "playing" | "result";

type SynthEvent = {
  time: number;
  freq: number;
  dur: number;
  type: OscillatorType;
  peak: number;
  vibrato?: boolean;
};

type SongData = {
  key: SongKey;
  title: string;
  subtitle: string;
  length: number;
  kick: number[];
  hat: number[];
  bass: SynthEvent[];
  lead: SynthEvent[];
  arp: SynthEvent[];
  pad: SynthEvent[];
};

const difficultyLabelMap: Record<DifficultyKey, string> = {
  veryEasy: "매우 쉬움",
  easy: "쉬움",
  normal: "보통",
  hard: "어려움",
  veryHard: "매우 어려움",
  extreme: "익스트림",
};

const difficultyLevelMap: Record<DifficultyKey, string> = {
  veryEasy: "1",
  easy: "2",
  normal: "3",
  hard: "4",
  veryHard: "5",
  extreme: "6",
};

const modeLabelMap: Record<ModeKey, string> = {
  normalMode: "일반 모드",
  hardcoreMode: "하드코어 모드",
  onlyPerfectMode: "Only Perfect",
};

const NOTES = {
  G2: 98.0,
  A2: 110.0,
  B2: 123.47,
  C3: 130.81,
  D3: 146.83,
  E3: 164.81,
  F3: 174.61,
  G3: 196.0,
  A3: 220.0,
  B3: 246.94,
  C4: 261.63,
  D4: 293.66,
  E4: 329.63,
  F4: 349.23,
  G4: 392.0,
  A4: 440.0,
  B4: 493.88,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  F5: 698.46,
  G5: 783.99,
  A5: 880.0,
  B5: 987.77,
  C6: 1046.5,
  D6: 1174.66,
  E6: 1318.51,
} as const;

function makePulseTimes(length: number, interval: number, offset = 0) {
  const result: number[] = [];
  for (let t = offset; t < length; t += interval) result.push(t);
  return result;
}

function createBassLine(freqPattern: number[], length: number): SynthEvent[] {
  const times = makePulseTimes(length, 600, 0);
  return times.map((time, index) => ({
    time,
    freq: freqPattern[index % freqPattern.length],
    dur: 0.42,
    type: "sawtooth",
    peak: 0.072,
  }));
}

function createLeadLine(
  freqPattern: number[],
  length: number,
  step = 300,
  peak = 0.11
): SynthEvent[] {
  const times = makePulseTimes(length, step, 0);
  return times.map((time, index) => ({
    time,
    freq: freqPattern[index % freqPattern.length],
    dur: step <= 220 ? 0.14 : 0.18,
    type: "triangle",
    peak,
    vibrato: true,
  }));
}

function createArpLine(
  chords: number[][],
  length: number,
  peak = 0.05
): SynthEvent[] {
  const events: SynthEvent[] = [];
  const barLength = 2400;
  const step = 150;
  const arpPattern = [0, 1, 2, 1, 2, 3, 2, 1, 0, 1, 2, 3];

  for (
    let base = 0, barIndex = 0;
    base < length;
    base += barLength, barIndex++
  ) {
    const chord = chords[barIndex % chords.length];
    arpPattern.forEach((chordIndex, i) => {
      const time = base + i * step;
      if (time >= length) return;
      events.push({
        time,
        freq: chord[chordIndex % chord.length],
        dur: 0.08,
        type: "square",
        peak,
      });
    });
  }

  return events;
}

function createPadLine(
  chords: number[][],
  length: number,
  peak = 0.03
): SynthEvent[] {
  const events: SynthEvent[] = [];
  const barLength = 2400;

  for (
    let base = 0, barIndex = 0;
    base < length;
    base += barLength, barIndex++
  ) {
    const chord = chords[barIndex % chords.length];
    chord.forEach((freq) => {
      events.push({
        time: base,
        freq,
        dur: 1.8,
        type: "sine",
        peak,
      });
    });
  }

  return events;
}

function makeSongData(config: {
  key: SongKey;
  title: string;
  subtitle: string;
  bassPattern: number[];
  leadPattern: number[];
  arpChords: number[][];
  padChords: number[][];
  leadStep?: number;
  leadPeak?: number;
  arpPeak?: number;
  padPeak?: number;
}): SongData {
  const length = DEFAULT_SONG_LENGTH;
  return {
    key: config.key,
    title: config.title,
    subtitle: config.subtitle,
    length,
    kick: makePulseTimes(length, 600, 0),
    hat: makePulseTimes(length, 300, 150),
    bass: createBassLine(config.bassPattern, length),
    lead: createLeadLine(
      config.leadPattern,
      length,
      config.leadStep ?? 300,
      config.leadPeak ?? 0.11
    ),
    arp: createArpLine(config.arpChords, length, config.arpPeak ?? 0.05),
    pad: createPadLine(config.padChords, length, config.padPeak ?? 0.03),
  };
}

const SONG_LIBRARY: Record<SongKey, SongData> = {
  gpt1: makeSongData({
    key: "gpt1",
    title: "GPT1",
    subtitle: "기본곡 · 긴장감 있는 전자 리듬",
    bassPattern: [
      NOTES.A2,
      NOTES.A2,
      NOTES.B2,
      NOTES.B2,
      NOTES.G2,
      NOTES.G2,
      NOTES.D3,
      NOTES.D3,
    ],
    leadPattern: [
      NOTES.A4,
      NOTES.C5,
      NOTES.E5,
      NOTES.D5,
      NOTES.C5,
      NOTES.A4,
      NOTES.E5,
      NOTES.G5,
      NOTES.B4,
      NOTES.D5,
      NOTES.F5,
      NOTES.E5,
      NOTES.D5,
      NOTES.B4,
      NOTES.F5,
      NOTES.A5,
      NOTES.C5,
      NOTES.E5,
      NOTES.G5,
      NOTES.A5,
      NOTES.G5,
      NOTES.E5,
      NOTES.D5,
      NOTES.C5,
    ],
    arpChords: [
      [NOTES.A4, NOTES.C5, NOTES.E5, NOTES.A5],
      [NOTES.B4, NOTES.D5, NOTES.F5, NOTES.A5],
      [NOTES.G4, NOTES.B4, NOTES.D5, NOTES.G5],
      [NOTES.D5, NOTES.F5, NOTES.A5, NOTES.D6],
    ],
    padChords: [
      [NOTES.A3, NOTES.E4, NOTES.A4],
      [NOTES.B3, NOTES.F4, NOTES.B4],
      [NOTES.G3, NOTES.D4, NOTES.G4],
      [NOTES.D4, NOTES.A4, NOTES.D5],
    ],
  }),

  gpt2: makeSongData({
    key: "gpt2",
    title: "GPT2",
    subtitle: "사이버 느낌 · 더 빠른 상승감",
    bassPattern: [
      NOTES.C3,
      NOTES.C3,
      NOTES.D3,
      NOTES.D3,
      NOTES.A2,
      NOTES.A2,
      NOTES.E3,
      NOTES.E3,
    ],
    leadPattern: [
      NOTES.E4,
      NOTES.G4,
      NOTES.A4,
      NOTES.C5,
      NOTES.B4,
      NOTES.A4,
      NOTES.G4,
      NOTES.E4,
      NOTES.F4,
      NOTES.A4,
      NOTES.C5,
      NOTES.D5,
      NOTES.C5,
      NOTES.A4,
      NOTES.G4,
      NOTES.E4,
      NOTES.G4,
      NOTES.A4,
      NOTES.C5,
      NOTES.E5,
      NOTES.D5,
      NOTES.C5,
      NOTES.A4,
      NOTES.G4,
    ],
    arpChords: [
      [NOTES.C5, NOTES.E5, NOTES.G5, NOTES.C6],
      [NOTES.D5, NOTES.F5, NOTES.A5, NOTES.D6],
      [NOTES.A4, NOTES.C5, NOTES.E5, NOTES.A5],
      [NOTES.E5, NOTES.G5, NOTES.B5, NOTES.E6],
    ],
    padChords: [
      [NOTES.C4, NOTES.G4, NOTES.C5],
      [NOTES.D4, NOTES.A4, NOTES.D5],
      [NOTES.A3, NOTES.E4, NOTES.A4],
      [NOTES.E4, NOTES.B4, NOTES.E5],
    ],
    leadStep: 300,
  }),

  gpt3: makeSongData({
    key: "gpt3",
    title: "GPT3",
    subtitle: "보스전 느낌 · 더 강한 긴장감",
    bassPattern: [
      NOTES.G2,
      NOTES.G2,
      NOTES.A2,
      NOTES.A2,
      NOTES.F3,
      NOTES.F3,
      NOTES.D3,
      NOTES.D3,
    ],
    leadPattern: [
      NOTES.D5,
      NOTES.F5,
      NOTES.G5,
      NOTES.A5,
      NOTES.G5,
      NOTES.F5,
      NOTES.D5,
      NOTES.C5,
      NOTES.E5,
      NOTES.G5,
      NOTES.A5,
      NOTES.C6,
      NOTES.A5,
      NOTES.G5,
      NOTES.E5,
      NOTES.D5,
      NOTES.F5,
      NOTES.A5,
      NOTES.C6,
      NOTES.D6,
      NOTES.C6,
      NOTES.A5,
      NOTES.G5,
      NOTES.F5,
    ],
    arpChords: [
      [NOTES.G4, NOTES.B4, NOTES.D5, NOTES.G5],
      [NOTES.A4, NOTES.C5, NOTES.E5, NOTES.A5],
      [NOTES.F4, NOTES.A4, NOTES.C5, NOTES.F5],
      [NOTES.D5, NOTES.F5, NOTES.A5, NOTES.D6],
    ],
    padChords: [
      [NOTES.G3, NOTES.D4, NOTES.G4],
      [NOTES.A3, NOTES.E4, NOTES.A4],
      [NOTES.F3, NOTES.C4, NOTES.F4],
      [NOTES.D4, NOTES.A4, NOTES.D5],
    ],
    leadStep: 300,
  }),

  gpt4: makeSongData({
    key: "gpt4",
    title: "GPT4",
    subtitle: "더 웅장한 리드 · 규칙적인 메인 리프",
    bassPattern: [
      NOTES.A2,
      NOTES.A2,
      NOTES.G2,
      NOTES.G2,
      NOTES.D3,
      NOTES.D3,
      NOTES.E3,
      NOTES.E3,
    ],
    leadPattern: [
      NOTES.A4,
      NOTES.C5,
      NOTES.E5,
      NOTES.C5,
      NOTES.A4,
      NOTES.C5,
      NOTES.E5,
      NOTES.G5,
      NOTES.G4,
      NOTES.B4,
      NOTES.D5,
      NOTES.B4,
      NOTES.G4,
      NOTES.B4,
      NOTES.D5,
      NOTES.G5,
      NOTES.D5,
      NOTES.F5,
      NOTES.A5,
      NOTES.F5,
      NOTES.D5,
      NOTES.F5,
      NOTES.A5,
      NOTES.C6,
      NOTES.E5,
      NOTES.G5,
      NOTES.B5,
      NOTES.G5,
      NOTES.E5,
      NOTES.G5,
      NOTES.B5,
      NOTES.E6,
    ],
    arpChords: [
      [NOTES.A4, NOTES.C5, NOTES.E5, NOTES.A5],
      [NOTES.G4, NOTES.B4, NOTES.D5, NOTES.G5],
      [NOTES.D5, NOTES.F5, NOTES.A5, NOTES.D6],
      [NOTES.E5, NOTES.G5, NOTES.B5, NOTES.E6],
    ],
    padChords: [
      [NOTES.A3, NOTES.E4, NOTES.A4],
      [NOTES.G3, NOTES.D4, NOTES.G4],
      [NOTES.D4, NOTES.A4, NOTES.D5],
      [NOTES.E4, NOTES.B4, NOTES.E5],
    ],
    leadStep: 240,
  }),

  gpt5: makeSongData({
    key: "gpt5",
    title: "GPT5",
    subtitle: "최상위 스테이지 · 반복감 강한 상위 리프",
    bassPattern: [
      NOTES.C3,
      NOTES.C3,
      NOTES.D3,
      NOTES.D3,
      NOTES.E3,
      NOTES.E3,
      NOTES.F3,
      NOTES.F3,
    ],
    leadPattern: [
      NOTES.C5,
      NOTES.E5,
      NOTES.G5,
      NOTES.E5,
      NOTES.C5,
      NOTES.E5,
      NOTES.G5,
      NOTES.B5,
      NOTES.D5,
      NOTES.F5,
      NOTES.A5,
      NOTES.F5,
      NOTES.D5,
      NOTES.F5,
      NOTES.A5,
      NOTES.C6,
      NOTES.E5,
      NOTES.G5,
      NOTES.B5,
      NOTES.G5,
      NOTES.E5,
      NOTES.G5,
      NOTES.B5,
      NOTES.D6,
      NOTES.F5,
      NOTES.A5,
      NOTES.C6,
      NOTES.A5,
      NOTES.F5,
      NOTES.A5,
      NOTES.C6,
      NOTES.E6,
    ],
    arpChords: [
      [NOTES.C5, NOTES.E5, NOTES.G5, NOTES.C6],
      [NOTES.D5, NOTES.F5, NOTES.A5, NOTES.D6],
      [NOTES.E5, NOTES.G5, NOTES.B5, NOTES.E6],
      [NOTES.F5, NOTES.A5, NOTES.C6, NOTES.E6],
    ],
    padChords: [
      [NOTES.C4, NOTES.G4, NOTES.C5],
      [NOTES.D4, NOTES.A4, NOTES.D5],
      [NOTES.E4, NOTES.B4, NOTES.E5],
      [NOTES.F4, NOTES.C5, NOTES.F5],
    ],
    leadStep: 210,
  }),

  gpt6: makeSongData({
    key: "gpt6",
    title: "GPT6",
    subtitle: "리듬감 있는 힐링 · 편안하고 맑은 분위기",
    bassPattern: [
      NOTES.C3,
      NOTES.C3,
      NOTES.G2,
      NOTES.G2,
      NOTES.A2,
      NOTES.A2,
      NOTES.F3,
      NOTES.F3,
    ],
    leadPattern: [
      NOTES.E4,
      NOTES.G4,
      NOTES.A4,
      NOTES.G4,
      NOTES.E4,
      NOTES.G4,
      NOTES.A4,
      NOTES.C5,
      NOTES.D4,
      NOTES.G4,
      NOTES.B4,
      NOTES.G4,
      NOTES.D4,
      NOTES.G4,
      NOTES.B4,
      NOTES.D5,
      NOTES.E4,
      NOTES.A4,
      NOTES.C5,
      NOTES.A4,
      NOTES.E4,
      NOTES.A4,
      NOTES.C5,
      NOTES.E5,
      NOTES.C4,
      NOTES.F4,
      NOTES.A4,
      NOTES.F4,
      NOTES.C4,
      NOTES.F4,
      NOTES.A4,
      NOTES.C5,
    ],
    arpChords: [
      [NOTES.C5, NOTES.E5, NOTES.G5, NOTES.C6],
      [NOTES.G4, NOTES.B4, NOTES.D5, NOTES.G5],
      [NOTES.A4, NOTES.C5, NOTES.E5, NOTES.A5],
      [NOTES.F4, NOTES.A4, NOTES.C5, NOTES.F5],
    ],
    padChords: [
      [NOTES.C4, NOTES.G4, NOTES.C5],
      [NOTES.G3, NOTES.D4, NOTES.G4],
      [NOTES.A3, NOTES.E4, NOTES.A4],
      [NOTES.F3, NOTES.C4, NOTES.F4],
    ],
    leadStep: 270,
    leadPeak: 0.095,
    arpPeak: 0.04,
    padPeak: 0.04,
  }),
};

const PHRASE_LIBRARY: Record<string, number[][]> = {
  A: [[0], [1], [2], [3], [1], [2], [0], [3]],
  B: [[0], [1, 2], [3], [2], [1], [0], [2], [3]],
  C: [[0], [2], [1], [3], [0], [2], [1], [3]],
  D: [[0], [1], [0], [2], [1], [3], [2], [3]],
  E: [[0, 1], [2], [3], [1], [0], [2, 3], [1], [0]],
  F: [[0], [1, 3], [2], [0, 2], [1], [3], [0], [2]],
  G: [[0, 2], [1], [3], [0, 1], [2], [1, 3], [0], [2, 3]],
  H: [[0, 1], [2, 3], [1], [0, 2], [3], [1, 2], [0], [3]],
};

const CHART_BLUEPRINTS: Record<
  DifficultyKey,
  { step: number; phrases: string[] }
> = {
  veryEasy: { step: 340, phrases: ["A", "C"] },
  easy: { step: 300, phrases: ["A", "B", "C", "D"] },
  normal: { step: 270, phrases: ["B", "C", "D", "E"] },
  hard: { step: 235, phrases: ["D", "E", "F", "G"] },
  veryHard: { step: 205, phrases: ["E", "F", "G", "H"] },
  extreme: { step: 180, phrases: ["F", "G", "H"] },
};

const SONG_PHRASE_ORDER: Record<SongKey, string[]> = {
  gpt1: ["A", "B", "C", "D", "E", "F", "C", "D", "E", "F", "G", "H"],
  gpt2: ["B", "D", "E", "F", "G", "C", "E", "F", "H", "G", "D", "H"],
  gpt3: ["C", "E", "F", "G", "H", "D", "G", "H", "F", "E", "H", "G"],
  gpt4: ["F", "F", "G", "G", "H", "H", "G", "F", "H", "G", "F", "G"],
  gpt5: ["H", "H", "G", "G", "F", "F", "H", "H", "G", "F", "H", "G"],
  gpt6: ["A", "C", "B", "D", "E", "C", "A", "B", "D", "E", "C", "B"],
};

function buildChart(song: SongKey, difficulty: DifficultyKey, length: number) {
  const blueprint = CHART_BLUEPRINTS[difficulty];
  const allowed = new Set(blueprint.phrases);
  const sourceOrder = SONG_PHRASE_ORDER[song];
  const order = sourceOrder.filter((name) => allowed.has(name));
  const patternNames = order.length > 0 ? order : blueprint.phrases;

  const result: Array<{ time: number; lane: number }> = [];
  let time = 700;
  let phraseIndex = 0;

  while (time < length - 800) {
    const phraseName = patternNames[phraseIndex % patternNames.length];
    const phrase = PHRASE_LIBRARY[phraseName];

    for (const group of phrase) {
      if (time >= length - 700) break;
      group.forEach((lane) => {
        result.push({ time, lane });
      });
      time += blueprint.step;
    }

    phraseIndex += 1;
  }

  return result;
}

function getJudge(
  diff: number,
  windows: { perfect: number; good: number; miss: number }
) {
  const abs = Math.abs(diff);
  if (abs <= windows.perfect) return { label: "PERFECT" as const, score: 1000 };
  if (abs <= windows.good) return { label: "GOOD" as const, score: 600 };
  if (abs <= windows.miss) return { label: "MISS" as const, score: 0 };
  return null;
}

function formatMs(ms: number) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function App() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [difficulty, setDifficulty] = useState<DifficultyKey>("veryEasy");
  const [mode, setMode] = useState<ModeKey>("normalMode");
  const [song, setSong] = useState<SongKey>("gpt1");
  const [countdown, setCountdown] = useState(3);
  const [time, setTime] = useState(0);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [judgeText, setJudgeText] = useState("READY");
  const [pressedLane, setPressedLane] = useState<number | null>(null);
  const [hitMap, setHitMap] = useState<boolean[]>([]);
  const [stats, setStats] = useState({ perfect: 0, good: 0, miss: 0 });
  const [musicVolume, setMusicVolume] = useState(40);
  const [showSettings, setShowSettings] = useState(true);
  const [resultTitle, setResultTitle] = useState("결과");
  const [judgeFxList, setJudgeFxList] = useState<
    Array<{
      id: number;
      label: JudgeFxLabel;
      lane: number;
    }>
  >([]);
  const [isPreviewing, setIsPreviewing] = useState(false);

  const activeSong = useMemo(() => SONG_LIBRARY[song], [song]);
  const activeChart = useMemo(
    () => buildChart(song, difficulty, activeSong.length),
    [song, difficulty, activeSong.length]
  );

  const diffSettings = DIFFICULTY_SETTINGS[difficulty];
  const APPROACH_TIME = diffSettings.approachTime;
  const PERFECT_WINDOW = diffSettings.perfect;
  const GOOD_WINDOW = diffSettings.good;
  const MISS_WINDOW = diffSettings.miss;

  const isHardcore = mode === "hardcoreMode";
  const isOnlyPerfect = mode === "onlyPerfectMode";

  const rafRef = useRef<number | null>(null);
  const countdownStartPerfRef = useRef<number | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const audioSongStartRef = useRef(0);
  const lastCountdownBeepRef = useRef<number | null>(null);
  const previewTimeoutRef = useRef<number | null>(null);

  const running = phase === "playing";
  const ended = phase === "result";

  const visibleNotes = useMemo(() => {
    return activeChart
      .map((note, index) => ({ ...note, index }))
      .filter((note) => !hitMap[note.index])
      .filter(
        (note) =>
          note.time >= time - 400 && note.time <= time + APPROACH_TIME + 400
      );
  }, [APPROACH_TIME, activeChart, hitMap, time]);

  const upcomingNotes = useMemo(() => {
    return activeChart
      .filter((note) => note.time >= time)
      .slice(0, 8)
      .map((note) => `${formatMs(note.time)} · ${LANES[note.lane].key}`);
  }, [activeChart, time]);

  useEffect(() => {
    setHitMap(activeChart.map(() => false));
  }, [activeChart]);

  useEffect(() => {
    if (masterGainRef.current) {
      masterGainRef.current.gain.value = musicVolume / 100;
    }
  }, [musicVolume]);

  const closeAudio = async () => {
    const ctx = audioContextRef.current;
    audioContextRef.current = null;
    masterGainRef.current = null;

    if (ctx) {
      try {
        await ctx.close();
      } catch {
        // ignore
      }
    }
  };

  const stopPreview = async () => {
    if (previewTimeoutRef.current) {
      window.clearTimeout(previewTimeoutRef.current);
      previewTimeoutRef.current = null;
    }

    if (isPreviewing || audioContextRef.current) {
      await closeAudio();
      setIsPreviewing(false);
      await new Promise((resolve) => window.setTimeout(resolve, 30));
    }
  };

  const showJudgeFx = (label: JudgeFxLabel, lane: number) => {
    const id = Date.now() + Math.random();
    setJudgeFxList((prev) => [...prev, { id, label, lane }]);

    window.setTimeout(() => {
      setJudgeFxList((prev) => prev.filter((v) => v.id !== id));
    }, 420);
  };

  const resetBoardOnly = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    countdownStartPerfRef.current = null;
    lastCountdownBeepRef.current = null;
    setCountdown(3);
    setTime(0);
    setScore(0);
    setCombo(0);
    setMaxCombo(0);
    setJudgeText("READY");
    setPressedLane(null);
    setHitMap(activeChart.map(() => false));
    setStats({ perfect: 0, good: 0, miss: 0 });
    setJudgeFxList([]);
  };

  const resetGame = async () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    await stopPreview();
    await closeAudio();
    resetBoardOnly();
    setResultTitle("결과");
    setPhase("idle");
  };

  useEffect(() => {
    void resetGame();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [difficulty, mode, song]);

  const finishGame = async (title: string) => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    setResultTitle(title);
    setPressedLane(null);
    setPhase("result");
    await closeAudio();
    setIsPreviewing(false);
  };

  const getFailTitle = () => {
    if (isOnlyPerfect) return "Only Perfect Failed";
    if (isHardcore) return "Hardcore Failed";
    return "Failed";
  };

  const shouldFailOnJudge = (judge: JudgeFxLabel) => {
    if (isOnlyPerfect) return judge !== "PERFECT";
    if (isHardcore) return judge === "MISS";
    return false;
  };

  useEffect(() => {
    const onKeyDown = async (e: KeyboardEvent) => {
      if (e.repeat) return;

      if (e.code === "Space") {
        e.preventDefault();
        if (phase === "idle" || phase === "result") {
          await beginGame();
        }
        return;
      }

      if (e.code === "Escape") {
        e.preventDefault();
        if (phase === "countdown" || phase === "playing") {
          await finishGame("포기함");
        }
        return;
      }

      const laneIndex = LANES.findIndex((lane) => lane.code === e.code);
      if (laneIndex === -1) return;

      setPressedLane(laneIndex);
      window.setTimeout(() => {
        setPressedLane((current) => (current === laneIndex ? null : current));
      }, 70);

      if (!running) return;

      const candidates = activeChart
        .map((note, index) => ({ ...note, index }))
        .filter((note) => note.lane === laneIndex && !hitMap[note.index])
        .map((note) => ({ ...note, diff: time - note.time }))
        .filter((note) => Math.abs(note.diff) <= MISS_WINDOW)
        .sort((a, b) => Math.abs(a.diff) - Math.abs(b.diff));

      const target = candidates[0];

      if (!target) {
        setJudgeText("MISS");
        showJudgeFx("MISS", laneIndex);
        setCombo(0);
        setStats((s) => ({ ...s, miss: s.miss + 1 }));

        if (shouldFailOnJudge("MISS")) {
          window.setTimeout(() => {
            void finishGame(getFailTitle());
          }, 40);
        }
        return;
      }

      const judge = getJudge(target.diff, {
        perfect: PERFECT_WINDOW,
        good: GOOD_WINDOW,
        miss: MISS_WINDOW,
      });

      if (!judge) return;

      setHitMap((prev) => {
        const updated = [...prev];
        updated[target.index] = true;
        return updated;
      });

      setJudgeText(judge.label);
      showJudgeFx(judge.label, laneIndex);

      if (judge.label === "MISS") {
        setCombo(0);
        setStats((s) => ({ ...s, miss: s.miss + 1 }));

        if (shouldFailOnJudge("MISS")) {
          window.setTimeout(() => {
            void finishGame(getFailTitle());
          }, 40);
        }
        return;
      }

      if (judge.label === "GOOD") {
        if (isOnlyPerfect) {
          setCombo(0);
          setStats((s) => ({ ...s, good: s.good + 1 }));
          window.setTimeout(() => {
            void finishGame(getFailTitle());
          }, 40);
          return;
        }

        setScore((prev) => prev + judge.score + 70 + combo * 4);
        setCombo((prev) => {
          const next = prev + 1;
          setMaxCombo((m) => Math.max(m, next));
          return next;
        });
        setStats((s) => ({ ...s, good: s.good + 1 }));
        return;
      }

      setScore((prev) => prev + judge.score + 120 + combo * 7);
      setCombo((prev) => {
        const next = prev + 1;
        setMaxCombo((m) => Math.max(m, next));
        return next;
      });
      setStats((s) => ({ ...s, perfect: s.perfect + 1 }));
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    GOOD_WINDOW,
    MISS_WINDOW,
    PERFECT_WINDOW,
    activeChart,
    combo,
    hitMap,
    isHardcore,
    isOnlyPerfect,
    phase,
    running,
    time,
  ]);

  useEffect(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);

    const loop = (now: number) => {
      if (phase === "countdown") {
        if (!audioContextRef.current) return;

        if (countdownStartPerfRef.current === null) {
          countdownStartPerfRef.current = now;
          lastCountdownBeepRef.current = 3;
          playCountdownBeep(3);
          setCountdown(3);
        }

        const elapsed = now - countdownStartPerfRef.current;
        const secondsPassed = Math.floor(elapsed / 1000);
        const currentCount = Math.max(0, 3 - secondsPassed);

        if (currentCount !== lastCountdownBeepRef.current && currentCount > 0) {
          lastCountdownBeepRef.current = currentCount;
          setCountdown(currentCount);
          playCountdownBeep(currentCount);
        }

        if (elapsed >= 3000) {
          audioSongStartRef.current =
            audioContextRef.current.currentTime + 0.08;
          scheduleBgm(audioSongStartRef.current, activeSong);
          setJudgeText("START!");
          setCountdown(0);
          setPhase("playing");
          rafRef.current = requestAnimationFrame(loop);
          return;
        }

        rafRef.current = requestAnimationFrame(loop);
        return;
      }

      if (phase === "playing") {
        if (!audioContextRef.current) return;

        const nextTime =
          (audioContextRef.current.currentTime - audioSongStartRef.current) *
          1000;

        setTime(Math.max(0, nextTime));

        setHitMap((prev) => {
          const updated = [...prev];
          let changed = false;
          const missedLanes: number[] = [];

          activeChart.forEach((note, index) => {
            if (!updated[index] && nextTime - note.time > MISS_WINDOW) {
              updated[index] = true;
              changed = true;
              missedLanes.push(note.lane);
            }
          });

          if (missedLanes.length > 0) {
            setStats((s) => ({ ...s, miss: s.miss + missedLanes.length }));
            setCombo(0);
            setJudgeText("MISS");
            missedLanes.forEach((lane) => showJudgeFx("MISS", lane));

            if (isOnlyPerfect || isHardcore) {
              window.setTimeout(() => {
                void finishGame(getFailTitle());
              }, 40);
            }
          }

          return changed ? updated : prev;
        });

        if (nextTime >= activeSong.length) {
          void finishGame("게임 종료");
          return;
        }

        rafRef.current = requestAnimationFrame(loop);
      }
    };

    if (phase === "countdown" || phase === "playing") {
      rafRef.current = requestAnimationFrame(loop);
    }

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [MISS_WINDOW, activeChart, activeSong, isHardcore, isOnlyPerfect, phase]);

  const createAudio = async () => {
    if (audioContextRef.current) return;

    const AudioCtx =
      window.AudioContext ||
      // @ts-ignore
      window.webkitAudioContext;

    const ctx = new AudioCtx();
    const gain = ctx.createGain();

    gain.gain.value = musicVolume / 100;
    gain.connect(ctx.destination);

    audioContextRef.current = ctx;
    masterGainRef.current = gain;

    if (ctx.state === "suspended") {
      await ctx.resume();
    }
  };

  const playCountdownBeep = (count: number) => {
    if (!audioContextRef.current) return;

    const ctx = audioContextRef.current;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "square";
    osc.frequency.value = count === 1 ? 980 : 560;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.16, ctx.currentTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.15);

    osc.connect(gain);
    gain.connect(masterGainRef.current || ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.17);
  };

  const scheduleBgm = (startAt: number, songData: SongData) => {
    if (!audioContextRef.current || !masterGainRef.current) return;

    const ctx = audioContextRef.current;
    const gainNode = masterGainRef.current;

    const scheduleKick = (timeMs: number) => {
      const start = startAt + timeMs / 1000;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(150, start);
      osc.frequency.exponentialRampToValueAtTime(48, start + 0.08);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.22, start + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.1);

      osc.connect(gain);
      gain.connect(gainNode);
      osc.start(start);
      osc.stop(start + 0.12);
    };

    const scheduleHat = (timeMs: number) => {
      const start = startAt + timeMs / 1000;
      const buffer = ctx.createBuffer(1, ctx.sampleRate * 0.03, ctx.sampleRate);
      const data = buffer.getChannelData(0);

      for (let i = 0; i < data.length; i += 1) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
      }

      const source = ctx.createBufferSource();
      const hp = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      source.buffer = buffer;
      hp.type = "highpass";
      hp.frequency.value = 6000;
      gain.gain.setValueAtTime(0.08, start);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.03);

      source.connect(hp);
      hp.connect(gain);
      gain.connect(gainNode);
      source.start(start);
    };

    const scheduleSynthEvent = (event: SynthEvent) => {
      const start = startAt + event.time / 1000;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = event.type;
      osc.frequency.setValueAtTime(event.freq, start);

      if (event.vibrato) {
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.type = "sine";
        lfo.frequency.value = 6;
        lfoGain.gain.value = 4;
        lfo.connect(lfoGain);
        lfoGain.connect(osc.frequency);
        lfo.start(start);
        lfo.stop(start + event.dur + 0.05);
      }

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(event.peak, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + event.dur);

      osc.connect(gain);
      gain.connect(gainNode);
      osc.start(start);
      osc.stop(start + event.dur + 0.03);
    };

    songData.kick.forEach(scheduleKick);
    songData.hat.forEach(scheduleHat);
    songData.bass.forEach(scheduleSynthEvent);
    songData.lead.forEach(scheduleSynthEvent);
    songData.arp.forEach(scheduleSynthEvent);
    songData.pad.forEach(scheduleSynthEvent);
  };

  const startPreview = async () => {
    if (phase !== "idle" && phase !== "result") return;

    await stopPreview();
    await createAudio();

    if (!audioContextRef.current) return;

    const startAt = audioContextRef.current.currentTime + 0.05;
    audioSongStartRef.current = startAt;
    scheduleBgm(startAt, activeSong);
    setIsPreviewing(true);

    previewTimeoutRef.current = window.setTimeout(() => {
      void stopPreview();
    }, activeSong.length + 200);
  };

  const beginGame = async () => {
    await stopPreview();
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    await closeAudio();
    resetBoardOnly();
    await createAudio();
    setResultTitle("결과");
    setPhase("countdown");
  };

  const accuracyBase = stats.perfect + stats.good + stats.miss;
  const accuracy =
    accuracyBase === 0
      ? 100
      : Math.round(((stats.perfect + stats.good * 0.6) / accuracyBase) * 100);

  const progress = Math.min(100, (time / activeSong.length) * 100);
  const difficultyLabel = difficultyLabelMap[difficulty];
  const modeLabel = modeLabelMap[mode];

  return (
    <>
      <style>{`
        @keyframes judgePop {
          0% {
            opacity: 0;
            transform: translate(-50%, 12px) scale(0.72);
          }
          20% {
            opacity: 1;
            transform: translate(-50%, 0px) scale(1.08);
          }
          100% {
            opacity: 0;
            transform: translate(-50%, -18px) scale(1);
          }
        }
      `}</style>

      <div style={styles.app}>
        <div style={styles.layout}>
          <div style={styles.panel}>
            <h1 style={styles.title}>Only GPT Rhythm Game</h1>
            <p style={styles.sub}>
              스페이스바 시작 · ESC 포기 · D F J K 플레이
            </p>

            <div style={styles.badgeRow}>
              <div style={styles.difficultyBadge}>
                현재 난이도: {difficultyLabel}
              </div>
              <div
                style={{
                  ...styles.modeBadge,
                  ...(isHardcore ? styles.modeBadgeHardcore : {}),
                  ...(isOnlyPerfect ? styles.modeBadgeOnlyPerfect : {}),
                }}
              >
                현재 모드: {modeLabel}
              </div>
              <div style={styles.songBadge}>현재 곡: {activeSong.title}</div>
            </div>

            <div style={styles.buttonRow}>
              <button style={styles.button} onClick={beginGame}>
                시작 (Space)
              </button>

              <button
                style={styles.buttonSecondary}
                onClick={() => {
                  void resetGame();
                }}
              >
                리셋
              </button>

              <button
                style={styles.buttonSecondary}
                onClick={() => setShowSettings((v) => !v)}
              >
                {showSettings ? "설정 닫기" : "설정 열기"}
              </button>
            </div>

            {showSettings && (
              <div style={styles.settingsBox}>
                <div style={styles.settingTitle}>설정</div>

                <div style={styles.settingRow}>
                  <label style={styles.settingLabel}>난이도</label>
                  <select
                    value={difficulty}
                    onChange={(e) =>
                      setDifficulty(e.target.value as DifficultyKey)
                    }
                    style={styles.select}
                  >
                    <option value="veryEasy">매우 쉬움</option>
                    <option value="easy">쉬움</option>
                    <option value="normal">보통</option>
                    <option value="hard">어려움</option>
                    <option value="veryHard">매우 어려움</option>
                    <option value="extreme">익스트림</option>
                  </select>
                  <div style={styles.volumeValue}>
                    {difficultyLevelMap[difficulty]}
                  </div>
                </div>

                <div style={styles.settingRow}>
                  <label style={styles.settingLabel}>모드</label>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as ModeKey)}
                    style={styles.select}
                  >
                    <option value="normalMode">일반 모드</option>
                    <option value="hardcoreMode">하드코어 모드</option>
                    <option value="onlyPerfectMode">Only Perfect</option>
                  </select>
                  <div style={styles.volumeValue}>
                    {mode === "normalMode"
                      ? "N"
                      : mode === "hardcoreMode"
                      ? "H"
                      : "P"}
                  </div>
                </div>

                <div style={styles.settingRow}>
                  <label style={styles.settingLabel}>배경음악 음량</label>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={musicVolume}
                    onChange={(e) => setMusicVolume(Number(e.target.value))}
                    style={styles.slider}
                  />
                  <div style={styles.volumeValue}>{musicVolume}</div>
                </div>

                <div style={styles.settingHint}>
                  곡 / 난이도 / 모드를 바꾸면 자동으로 리셋돼
                </div>
              </div>
            )}

            <div style={styles.statGrid}>
              <div style={styles.card}>
                <div style={styles.cardLabel}>점수</div>
                <div style={styles.cardValue}>{score.toLocaleString()}</div>
              </div>
              <div style={styles.card}>
                <div style={styles.cardLabel}>콤보</div>
                <div style={styles.cardValue}>{combo}</div>
              </div>
              <div style={styles.card}>
                <div style={styles.cardLabel}>정확도</div>
                <div style={styles.cardValue}>{accuracy}%</div>
              </div>
              <div style={styles.card}>
                <div style={styles.cardLabel}>최대 콤보</div>
                <div style={styles.cardValue}>{maxCombo}</div>
              </div>
            </div>

            <div style={styles.progressWrap}>
              <div style={styles.progressText}>
                <span>진행도</span>
                <span>
                  {formatMs(time)} / {formatMs(activeSong.length)}
                </span>
              </div>
              <div style={styles.progressBarBg}>
                <div
                  style={{ ...styles.progressBarFill, width: `${progress}%` }}
                />
              </div>
            </div>

            <div style={styles.judgeBox}>
              <div>
                <div style={styles.cardLabel}>판정</div>
                <div style={styles.judgeValue}>
                  {phase === "countdown" ? countdown : judgeText}
                </div>
              </div>
              <div style={styles.countBadge}>
                {hitMap.filter(Boolean).length}/{activeChart.length}
              </div>
            </div>

            <div style={styles.previewBox}>
              <div style={styles.previewTitle}>다음 노트</div>
              {upcomingNotes.length === 0 ? (
                <div style={styles.previewItem}>끝</div>
              ) : (
                upcomingNotes.map((text, index) => (
                  <div key={index} style={styles.previewItem}>
                    {text}
                  </div>
                ))
              )}
            </div>

            <div style={styles.smallGrid}>
              <div style={styles.smallCard}>
                <div style={styles.cardLabel}>PERFECT</div>
                <div style={styles.smallValue}>{stats.perfect}</div>
              </div>
              <div style={styles.smallCard}>
                <div style={styles.cardLabel}>GOOD</div>
                <div style={styles.smallValue}>{stats.good}</div>
              </div>
              <div style={styles.smallCard}>
                <div style={styles.cardLabel}>MISS</div>
                <div style={styles.smallValue}>{stats.miss}</div>
              </div>
            </div>
          </div>

          <div style={styles.gameArea}>
            <div style={styles.hitZonePanel} />
            <div style={styles.hitLineGlow} />
            <div style={styles.hitLine} />
            <div style={styles.hitLineText}>여기서 누르기</div>

            <div style={styles.judgeFxLayer}>
              {judgeFxList.map((fx) => {
                const laneWidth = 100 / LANES.length;
                const left = fx.lane * laneWidth + laneWidth / 2;

                return (
                  <div
                    key={fx.id}
                    style={{
                      ...styles.judgeFx,
                      left: `${left}%`,
                      ...(fx.label === "MISS" ? styles.judgeFxMiss : {}),
                      ...(fx.label === "GOOD" ? styles.judgeFxGood : {}),
                      ...(fx.label === "PERFECT" ? styles.judgeFxPerfect : {}),
                    }}
                  >
                    {fx.label}
                  </div>
                );
              })}
            </div>

            <div style={styles.laneHeaderWrap}>
              {LANES.map((lane) => (
                <div key={lane.code} style={styles.laneHeader}>
                  {lane.key}
                </div>
              ))}
            </div>

            <div style={styles.laneWrap}>
              {LANES.map((lane, i) => (
                <div
                  key={lane.code}
                  style={{
                    ...styles.lane,
                    background:
                      pressedLane === i
                        ? "rgba(217,70,239,0.12)"
                        : "rgba(255,255,255,0.02)",
                  }}
                />
              ))}
            </div>

            {visibleNotes.map((note) => {
              const remaining = note.time - time;
              const progressRatio = 1 - remaining / APPROACH_TIME;
              const y = Math.max(
                0,
                Math.min(HIT_LINE_Y, progressRatio * HIT_LINE_Y)
              );
              const laneWidth = 100 / LANES.length;
              const left = note.lane * laneWidth;

              return (
                <div
                  key={note.index}
                  style={{
                    ...styles.noteWrap,
                    left: `${left}%`,
                    width: `${laneWidth}%`,
                    top: `${y}%`,
                  }}
                >
                  <div style={styles.note} />
                </div>
              );
            })}

            <div style={styles.keyRow}>
              {LANES.map((lane, i) => (
                <div
                  key={lane.code}
                  style={{
                    ...styles.keyBox,
                    background:
                      pressedLane === i
                        ? "rgba(217,70,239,0.35)"
                        : "rgba(15,23,42,0.95)",
                    color: pressedLane === i ? "#fff" : "#cbd5e1",
                  }}
                >
                  {lane.key}
                </div>
              ))}
            </div>

            {(phase === "idle" || phase === "countdown") && (
              <div style={styles.overlay}>
                <div>
                  <div style={styles.overlayTitle}>
                    {phase === "countdown" ? countdown : "SPACE"}
                  </div>
                  <div style={styles.overlayText}>
                    {phase === "countdown" ? "곧 시작" : "스페이스바로 시작"}
                  </div>
                </div>
              </div>
            )}

            {ended && (
              <div style={styles.overlay}>
                <div style={styles.resultBox}>
                  <div style={styles.resultTitle}>{resultTitle}</div>
                  <div style={styles.resultScore}>
                    {score.toLocaleString()}점
                  </div>
                  <div style={styles.resultSub}>
                    곡 {activeSong.title} · 난이도 {difficultyLabel} · 모드{" "}
                    {modeLabel}
                  </div>
                  <div style={styles.resultSub}>
                    정확도 {accuracy}% · 최대 콤보 {maxCombo}
                  </div>
                  <div style={styles.resultRow}>
                    PERFECT {stats.perfect} · GOOD {stats.good} · MISS{" "}
                    {stats.miss}
                  </div>
                  <div style={styles.resultHint}>
                    스페이스바를 누르면 다시 시작
                  </div>
                </div>
              </div>
            )}
          </div>

          <div style={styles.songPanel}>
            <div style={styles.songPanelTitle}>SONG SELECT</div>

            <div style={styles.songPanelBox}>
              <div style={styles.songPanelLabel}>노래 선택</div>
              <select
                value={song}
                onChange={(e) => setSong(e.target.value as SongKey)}
                style={styles.songSelect}
              >
                <option value="gpt1">GPT1</option>
                <option value="gpt2">GPT2</option>
                <option value="gpt3">GPT3</option>
                <option value="gpt4">GPT4</option>
                <option value="gpt5">GPT5</option>
                <option value="gpt6">GPT6</option>
              </select>

              <div style={styles.songNowBadge}>
                NOW PLAYING: {activeSong.title}
              </div>
              <div style={styles.songDesc}>{activeSong.subtitle}</div>

              <div style={styles.previewButtonRow}>
                <button
                  style={styles.previewButton}
                  onClick={startPreview}
                  disabled={
                    isPreviewing || phase === "countdown" || phase === "playing"
                  }
                >
                  미리듣기
                </button>
                <button
                  style={styles.previewStopButton}
                  onClick={() => {
                    void stopPreview();
                  }}
                  disabled={!isPreviewing}
                >
                  정지
                </button>
              </div>
            </div>

            <div style={styles.songList}>
              {(
                ["gpt1", "gpt2", "gpt3", "gpt4", "gpt5", "gpt6"] as SongKey[]
              ).map((songKey) => {
                const songData = SONG_LIBRARY[songKey];
                const selected = songKey === song;

                return (
                  <button
                    key={songKey}
                    onClick={() => setSong(songKey)}
                    style={{
                      ...styles.songCard,
                      ...(selected ? styles.songCardActive : {}),
                    }}
                  >
                    <div style={styles.songCardTitle}>{songData.title}</div>
                    <div style={styles.songCardSub}>{songData.subtitle}</div>
                  </button>
                );
              })}
            </div>

            <div style={styles.songHintBox}>
              미리듣기로 곡을 들어볼 수 있고,
              <br />
              곡을 바꾸거나 게임을 시작하면 미리듣기는 자동으로 멈춰.
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

const styles: Record<string, React.CSSProperties> = {
  app: {
    minHeight: "100vh",
    background: "linear-gradient(180deg, #020617 0%, #0f172a 100%)",
    color: "white",
    padding: 20,
    fontFamily: "Arial, sans-serif",
    boxSizing: "border-box",
    overflow: "hidden",
  },

  layout: {
    width: "100%",
    maxWidth: 1600,
    minWidth: 1520,
    margin: "0 auto",
    display: "grid",
    gridTemplateColumns: "390px minmax(640px, 1fr) 250px",
    gap: 20,
    alignItems: "start",
  },

  panel: {
    width: 390,
    background: "rgba(15,23,42,0.92)",
    border: "1px solid #334155",
    borderRadius: 24,
    padding: 20,
    boxShadow: "0 20px 50px rgba(0,0,0,0.35)",
    boxSizing: "border-box",
  },

  title: { margin: 0, fontSize: 30, lineHeight: 1.2 },
  sub: { marginTop: 8, color: "#94a3b8", fontSize: 14 },

  badgeRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 12,
    marginBottom: 4,
  },

  difficultyBadge: {
    display: "inline-block",
    padding: "8px 12px",
    borderRadius: 12,
    background: "rgba(34,211,238,0.12)",
    border: "1px solid rgba(34,211,238,0.25)",
    color: "#67e8f9",
    fontSize: 13,
    fontWeight: 700,
  },

  modeBadge: {
    display: "inline-block",
    padding: "8px 12px",
    borderRadius: 12,
    background: "rgba(192,132,252,0.12)",
    border: "1px solid rgba(192,132,252,0.25)",
    color: "#e9d5ff",
    fontSize: 13,
    fontWeight: 700,
  },

  modeBadgeHardcore: {
    background: "rgba(251,113,133,0.12)",
    border: "1px solid rgba(251,113,133,0.3)",
    color: "#fda4af",
  },

  modeBadgeOnlyPerfect: {
    background: "rgba(250,204,21,0.12)",
    border: "1px solid rgba(250,204,21,0.3)",
    color: "#fde047",
  },

  songBadge: {
    display: "inline-block",
    padding: "8px 12px",
    borderRadius: 12,
    background: "rgba(96,165,250,0.12)",
    border: "1px solid rgba(96,165,250,0.25)",
    color: "#93c5fd",
    fontSize: 13,
    fontWeight: 700,
  },

  buttonRow: {
    display: "flex",
    gap: 10,
    marginTop: 18,
    marginBottom: 18,
    flexWrap: "wrap",
  },

  button: {
    border: "none",
    background: "#7c3aed",
    color: "white",
    padding: "12px 18px",
    borderRadius: 14,
    fontSize: 16,
    cursor: "pointer",
  },

  buttonSecondary: {
    border: "1px solid #475569",
    background: "#1e293b",
    color: "white",
    padding: "12px 18px",
    borderRadius: 14,
    fontSize: 16,
    cursor: "pointer",
  },

  settingsBox: {
    background: "#020617",
    border: "1px solid #334155",
    borderRadius: 18,
    padding: 14,
    marginBottom: 16,
  },

  settingTitle: { fontWeight: 700, marginBottom: 10 },

  settingRow: {
    display: "grid",
    gridTemplateColumns: "110px 1fr 42px",
    gap: 10,
    alignItems: "center",
    marginBottom: 10,
  },

  settingLabel: { color: "#cbd5e1", fontSize: 14 },
  slider: { width: "100%" },
  volumeValue: { textAlign: "right", fontWeight: 700 },
  settingHint: { marginTop: 10, color: "#94a3b8", fontSize: 13 },

  select: {
    width: "100%",
    height: 38,
    borderRadius: 10,
    border: "1px solid #475569",
    background: "#0f172a",
    color: "white",
    padding: "0 10px",
    fontSize: 14,
    outline: "none",
  },

  statGrid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 },

  card: {
    background: "#020617",
    border: "1px solid #334155",
    borderRadius: 18,
    padding: 14,
  },

  cardLabel: { color: "#94a3b8", fontSize: 12, marginBottom: 6 },
  cardValue: { fontSize: 28, fontWeight: 700 },

  progressWrap: { marginTop: 16 },

  progressText: {
    display: "flex",
    justifyContent: "space-between",
    fontSize: 13,
    color: "#cbd5e1",
    marginBottom: 8,
  },

  progressBarBg: {
    width: "100%",
    height: 10,
    background: "#1e293b",
    borderRadius: 999,
    overflow: "hidden",
  },

  progressBarFill: {
    height: "100%",
    background: "linear-gradient(90deg, #22d3ee 0%, #d946ef 100%)",
  },

  judgeBox: {
    marginTop: 16,
    background: "#020617",
    border: "1px solid #334155",
    borderRadius: 18,
    padding: 14,
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
  },

  judgeValue: { fontSize: 26, fontWeight: 700 },

  countBadge: {
    background: "#d946ef",
    padding: "8px 12px",
    borderRadius: 12,
    fontWeight: 700,
  },

  previewBox: {
    marginTop: 16,
    background: "#020617",
    border: "1px solid #334155",
    borderRadius: 18,
    padding: 14,
    minHeight: 200,
  },

  previewTitle: { fontWeight: 700, marginBottom: 10 },

  previewItem: {
    color: "#cbd5e1",
    fontSize: 14,
    padding: "4px 0",
    borderBottom: "1px solid rgba(148,163,184,0.12)",
  },

  smallGrid: {
    marginTop: 16,
    display: "grid",
    gridTemplateColumns: "1fr 1fr 1fr",
    gap: 10,
  },

  smallCard: {
    background: "#020617",
    border: "1px solid #334155",
    borderRadius: 18,
    padding: 12,
    textAlign: "center",
  },

  smallValue: { fontSize: 24, fontWeight: 700 },

  gameArea: {
    position: "relative",
    width: "100%",
    height: 860,
    background: "linear-gradient(180deg, #0f172a 0%, #020617 100%)",
    border: "1px solid #334155",
    borderRadius: 24,
    overflow: "hidden",
    boxShadow: "0 20px 50px rgba(0,0,0,0.35)",
  },

  laneHeaderWrap: {
    position: "absolute",
    top: 10,
    left: 0,
    right: 0,
    display: "grid",
    gridTemplateColumns: "repeat(4, 1fr)",
    zIndex: 2,
  },

  laneHeader: {
    textAlign: "center",
    color: "#94a3b8",
    fontWeight: 700,
    fontSize: 22,
  },

  laneWrap: {
    position: "absolute",
    inset: 0,
    display: "grid",
    gridTemplateColumns: "repeat(4, 1fr)",
  },

  lane: {
    borderLeft: "1px solid #1e293b",
    borderRight: "1px solid #1e293b",
  },

  hitZonePanel: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 18,
    height: 270,
    borderTop: "1px solid rgba(244,114,182,0.28)",
    background: "rgba(15,23,42,0.22)",
    zIndex: 1,
    pointerEvents: "none",
  },

  hitLineGlow: {
    position: "absolute",
    left: 0,
    right: 0,
    top: `${HIT_LINE_Y}%`,
    height: 14,
    background: "rgba(217,70,239,0.18)",
    filter: "blur(8px)",
    zIndex: 1,
  },

  hitLine: {
    position: "absolute",
    left: 0,
    right: 0,
    top: `${HIT_LINE_Y}%`,
    height: 4,
    background: "#d946ef",
    boxShadow: "0 0 18px rgba(217,70,239,0.9)",
    zIndex: 2,
  },

  hitLineText: {
    position: "absolute",
    right: 18,
    top: `calc(${HIT_LINE_Y}% - 30px)`,
    color: "#f0abfc",
    fontWeight: 800,
    fontSize: 16,
    zIndex: 2,
  },

  judgeFxLayer: {
    position: "absolute",
    left: 12,
    right: 12,
    bottom: 152,
    height: 92,
    zIndex: 6,
    pointerEvents: "none",
  },

  judgeFx: {
    position: "absolute",
    top: "50%",
    transform: "translate(-50%, -50%)",
    fontWeight: 900,
    letterSpacing: 1,
    textShadow: "0 0 18px rgba(255,255,255,0.18)",
    animation: "judgePop 0.42s ease-out forwards",
    opacity: 0,
    whiteSpace: "nowrap",
    textAlign: "center",
  },

  judgeFxMiss: {
    color: "#fb7185",
    fontSize: 34,
  },

  judgeFxGood: {
    color: "#fde047",
    fontSize: 34,
  },

  judgeFxPerfect: {
    color: "#67e8f9",
    fontSize: 38,
  },

  noteWrap: {
    position: "absolute",
    transform: "translateY(-50%)",
    padding: "0 8px",
    boxSizing: "border-box",
    zIndex: 3,
  },

  note: {
    height: 22,
    borderRadius: 14,
    background: "#67e8f9",
    boxShadow: "0 0 20px rgba(103,232,249,0.9)",
    border: "1px solid #cffafe",
  },

  keyRow: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 18,
    display: "grid",
    gridTemplateColumns: "repeat(4, 1fr)",
    gap: 12,
    padding: "0 12px",
    zIndex: 4,
    boxSizing: "border-box",
  },

  keyBox: {
    height: 106,
    border: "1px solid rgba(100,116,139,0.42)",
    borderRadius: 18,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 48,
    fontWeight: 900,
    letterSpacing: 2,
    background: "rgba(15,23,42,0.95)",
    boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.03)",
  },

  overlay: {
    position: "absolute",
    inset: 0,
    background: "rgba(2,6,23,0.48)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 10,
  },

  overlayTitle: {
    fontSize: 120,
    fontWeight: 900,
    color: "#ffffff",
    textAlign: "center",
    textShadow: "0 0 24px rgba(103,232,249,0.85)",
  },

  overlayText: {
    textAlign: "center",
    marginTop: 12,
    color: "#cbd5e1",
    fontSize: 18,
  },

  resultBox: {
    minWidth: 420,
    padding: 28,
    borderRadius: 22,
    border: "1px solid #475569",
    background: "rgba(15,23,42,0.94)",
    boxShadow: "0 20px 50px rgba(0,0,0,0.45)",
    textAlign: "center",
  },

  resultTitle: {
    fontSize: 24,
    fontWeight: 800,
    marginBottom: 10,
  },

  resultScore: {
    fontSize: 54,
    fontWeight: 900,
    color: "#67e8f9",
    marginBottom: 10,
  },

  resultSub: {
    color: "#cbd5e1",
    marginBottom: 8,
    fontSize: 16,
  },

  resultRow: {
    color: "#94a3b8",
    marginBottom: 14,
    fontSize: 15,
  },

  resultHint: {
    color: "#f0abfc",
    fontWeight: 700,
    fontSize: 16,
  },

  songPanel: {
    width: 250,
    background: "rgba(15,23,42,0.92)",
    border: "1px solid #334155",
    borderRadius: 24,
    padding: 18,
    boxSizing: "border-box",
    boxShadow: "0 20px 50px rgba(0,0,0,0.35)",
  },

  songPanelTitle: {
    fontSize: 22,
    fontWeight: 800,
    marginBottom: 14,
  },

  songPanelBox: {
    background: "#020617",
    border: "1px solid #334155",
    borderRadius: 16,
    padding: 12,
    marginBottom: 14,
  },

  songPanelLabel: {
    color: "#cbd5e1",
    fontSize: 13,
    marginBottom: 8,
  },

  songSelect: {
    width: "100%",
    height: 40,
    borderRadius: 10,
    border: "1px solid #475569",
    background: "#0f172a",
    color: "white",
    padding: "0 10px",
    fontSize: 14,
    outline: "none",
  },

  songNowBadge: {
    marginTop: 10,
    padding: "8px 10px",
    borderRadius: 10,
    background: "rgba(34,211,238,0.12)",
    border: "1px solid rgba(34,211,238,0.2)",
    color: "#67e8f9",
    fontSize: 12,
    fontWeight: 700,
  },

  songDesc: {
    marginTop: 10,
    color: "#94a3b8",
    fontSize: 13,
    lineHeight: 1.4,
  },

  previewButtonRow: {
    marginTop: 12,
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: 8,
  },

  previewButton: {
    border: "none",
    background: "#0ea5e9",
    color: "white",
    padding: "10px 12px",
    borderRadius: 10,
    fontSize: 13,
    fontWeight: 700,
    cursor: "pointer",
  },

  previewStopButton: {
    border: "1px solid #475569",
    background: "#1e293b",
    color: "white",
    padding: "10px 12px",
    borderRadius: 10,
    fontSize: 13,
    fontWeight: 700,
    cursor: "pointer",
  },

  songList: {
    display: "flex",
    flexDirection: "column",
    gap: 10,
  },

  songCard: {
    width: "100%",
    textAlign: "left",
    border: "1px solid #334155",
    background: "#020617",
    color: "white",
    borderRadius: 14,
    padding: 12,
    cursor: "pointer",
  },

  songCardActive: {
    border: "1px solid #38bdf8",
    background: "rgba(14,165,233,0.12)",
    boxShadow: "0 0 0 1px rgba(56,189,248,0.12) inset",
  },

  songCardTitle: {
    fontSize: 16,
    fontWeight: 800,
    marginBottom: 4,
  },

  songCardSub: {
    color: "#94a3b8",
    fontSize: 12,
    lineHeight: 1.4,
  },

  songHintBox: {
    marginTop: 14,
    background: "#020617",
    border: "1px solid #334155",
    borderRadius: 14,
    padding: 12,
    color: "#94a3b8",
    fontSize: 12,
    lineHeight: 1.5,
  },
};
