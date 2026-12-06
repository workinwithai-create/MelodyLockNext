// MelodyLockNext — Full WorkinWithAI Audio Engine ship-gate
// Samples pinned to Meta Open Sound @514c926efecdb3c7812bf00eedf8e5c8d61dd681 (CC0 piano)
const SAMPLE_SHA = '514c926efecdb3c7812bf00eedf8e5c8d61dd681';
const BASE = `https://raw.githubusercontent.com/facebookincubator/Meta-open-sound/${SAMPLE_SHA}/systems/instruments/meta-piano/ogg/`;
const SAMPLES = {
  C3: 'INSPiano_Vel03_C3_01.ogg',
  E3: 'INSPiano_Vel03_E3_01.ogg',
  G3: 'INSPiano_Vel03_G3_01.ogg',
  A3: 'INSPiano_Vel03_A3_01.ogg',
  B3: 'INSPiano_Vel03_B3_01.ogg',
  C4: 'INSPiano_Vel03_C4_01.ogg',
  E4: 'INSPiano_Vel03_E4_01.ogg',
  G4: 'INSPiano_Vel03_G4_01.ogg'
};
const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD = 0.12;
const SAMPLE_RATE = 48000;
let ctx, master, compressor, timerId, nextStepTime = 0, step = 0, activeSources = [];
let buffers = {};
let rawBuffers = {};
let state = { bpm: 92, key: 0, chords: 'Am F C G', recipe: 'arpeggio', bars: 8, playing: false };
const noteMap = { C:0, 'C#':1, Db:1, D:2, 'D#':3, Eb:3, E:4, F:5, 'F#':6, Gb:6, G:7, 'G#':8, Ab:8, A:9, 'A#':10, Bb:10, B:11 };

function parseChord(ch) {
  ch = ch.trim();
  if (!ch) return [60, 64, 67];
  const rootName = ch.replace(/m|maj|dim|aug|\d|sus|add/gi, '').slice(0, 2) || 'C';
  const isMinor = /m(?!aj)/i.test(ch);
  const root = noteMap[rootName] ?? 0;
  const third = isMinor ? 3 : 4;
  return [root + 48, root + 48 + third, root + 48 + 7]; // C3 base
}

function transposeNotes(notes, semitones) {
  return notes.map(n => n + semitones);
}

function getSampleForNote(midi) {
  const map = { 48: 'C3', 52: 'E3', 55: 'G3', 57: 'A3', 59: 'B3', 60: 'C4', 64: 'E4', 67: 'G4' };
  let bestName = 'C4', bestDiff = 99, bestMidi = 60;
  for (const [mStr, name] of Object.entries(map)) {
    const m = parseInt(mStr);
    const d = Math.abs(midi - m);
    if (d < bestDiff && d <= 4) {
      bestDiff = d;
      bestName = name;
      bestMidi = m;
    }
  }
  return { name: bestName, shift: midi - bestMidi };
}

function playNote(midi, time, duration, velocity = 0.7, audioCtx = ctx, dest = master, trackSources = true) {
  if (!audioCtx || !buffers) return;
  const { name, shift } = getSampleForNote(midi);
  const buf = buffers[name];
  if (!buf) return;
  const src = audioCtx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = Math.pow(2, shift / 12);
  const gain = audioCtx.createGain();
  const atk = 0.008;
  const rel = Math.max(0.01, Math.min(0.05, duration * 0.15));
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(velocity, time + atk);
  gain.gain.setValueAtTime(velocity, time + Math.max(atk, duration - rel));
  gain.gain.linearRampToValueAtTime(0, time + duration);
  src.connect(gain);
  gain.connect(dest);
  src.start(time);
  src.stop(time + duration + 0.02);
  if (trackSources) activeSources.push(src);
}

function scheduler() {
  while (nextStepTime < ctx.currentTime + SCHEDULE_AHEAD) {
    scheduleStep(step, nextStepTime);
    const stepDur = 60 / state.bpm / 4;
    nextStepTime += stepDur;
    step = (step + 1) % (state.bars * 16);
  }
}

function scheduleStep(s, time, audioCtx = ctx, dest = master, track = true) {
  const chordIdx = Math.floor(s / 16) % 4;
  const chordStrs = state.chords.split(/\s+/).filter(Boolean);
  const baseNotes = parseChord(chordStrs[chordIdx] || 'C');
  const notes = transposeNotes(baseNotes, state.key);
  // Chord bed on downbeat of each bar (step 0 of 16)
  if (s % 16 === 0) {
    notes.forEach(n => playNote(n, time, 60 / state.bpm * 3.8, 0.45, audioCtx, dest, track));
  }
  // Melody
  const recipe = state.recipe;
  if (recipe === 'arpeggio' && s % 4 === 0) {
    const m = notes[s % 3] + 12;
    playNote(m, time, 0.22, 0.75, audioCtx, dest, track);
  } else if (recipe === 'step' && s % 2 === 0) {
    const m = notes[0] + (s % 7) + 12;
    playNote(m, time, 0.16, 0.7, audioCtx, dest, track);
  } else if (recipe === 'hook' && [0, 4, 8, 12].includes(s % 16)) {
    const m = notes[1] + 12;
    playNote(m, time, 0.35, 0.85, audioCtx, dest, track);
  } else if (recipe === 'motif' && [0, 2, 6, 10].includes(s % 16)) {
    const offs = [0, 2, 4, 7];
    const m = notes[0] + offs[s % 4] + 12;
    playNote(m, time, 0.28, 0.8, audioCtx, dest, track);
  }
}

function start() {
  if (!ctx) {
    ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
    master = ctx.createGain();
    compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -1;
    compressor.knee.value = 0;
    compressor.ratio.value = 20;
    master.connect(compressor);
    compressor.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  state.playing = true;
  nextStepTime = ctx.currentTime + 0.1;
  step = 0;
  if (timerId) clearInterval(timerId);
  timerId = setInterval(scheduler, LOOKAHEAD_MS);
  document.getElementById('status').textContent = 'Playing';
  requestAnimationFrame(updatePlayhead);
}

function stop() {
  state.playing = false;
  if (timerId) clearInterval(timerId);
  timerId = null;
  activeSources.forEach(s => { try { s.stop(); } catch (e) {} });
  activeSources = [];
  document.getElementById('status').textContent = 'Stopped';
  document.getElementById('playhead').style.left = '0%';
}

function updatePlayhead() {
  if (!state.playing || !ctx) return;
  const elapsed = ctx.currentTime - (nextStepTime - (step * (60 / state.bpm / 4)));
  // Approximate position within the loop
  const totalDur = state.bars * 4 * 60 / state.bpm;
  const pos = ((ctx.currentTime - (nextStepTime - step * (60 / state.bpm / 4))) % totalDur) / totalDur;
  document.getElementById('playhead').style.left = (Math.max(0, Math.min(1, pos)) * 100) + '%';
  requestAnimationFrame(updatePlayhead);
}

async function loadSamples() {
  const keys = Object.keys(SAMPLES);
  let loaded = 0;
  const missing = [];
  await Promise.all(keys.map(k => fetch(BASE + SAMPLES[k])
    .then(r => { if (!r.ok) throw new Error(k); return r.arrayBuffer(); })
    .then(ab => { rawBuffers[k] = ab; return ctx ? ctx.decodeAudioData(ab.slice(0)) : new AudioContext().decodeAudioData(ab.slice(0)); })
    .then(buf => { buffers[k] = buf; loaded++; document.getElementById('progress').textContent = `Loading samples... ${loaded}/${keys.length}`; })
    .catch(e => { missing.push(k); document.getElementById('progress').textContent = `Missing: ${missing.join(', ')}`; })
  ));
  if (missing.length) throw new Error('Missing samples: ' + missing.join(', '));
  document.getElementById('progress').textContent = 'Ready — samples loaded';
}

async function exportWav(withTail = false) {
  document.getElementById('status').textContent = 'Rendering WAV…';
  const bars = state.bars;
  const bpm = state.bpm;
  const totalSamples = Math.round(bars * 4 * 60 / bpm * SAMPLE_RATE);
  const offline = new OfflineAudioContext(2, totalSamples + SAMPLE_RATE * 2, SAMPLE_RATE);
  const oComp = offline.createDynamicsCompressor();
  oComp.threshold.value = -1;
  oComp.ratio.value = 20;
  const oMaster = offline.createGain();
  oMaster.connect(oComp);
  oComp.connect(offline.destination);

  const offBufs = {};
  for (const [k, ab] of Object.entries(rawBuffers)) {
    offBufs[k] = await offline.decodeAudioData(ab.slice(0));
  }
  const origBuffers = buffers;
  buffers = offBufs;

  let t = 0;
  for (let s = 0; s < bars * 16; s++) {
    scheduleStep(s, t, offline, oMaster, false);
    t += 60 / bpm / 4;
  }
  const rendered = await offline.startRendering();
  buffers = origBuffers;

  if (!withTail) {
    for (let c = 0; c < 2; c++) {
      const ch = rendered.getChannelData(c);
      const tail = ch.subarray(totalSamples);
      for (let i = 0; i < Math.min(tail.length, totalSamples); i++) {
        ch[i] += tail[i] * 0.6;
      }
    }
  }
  let peak = 0;
  const len = withTail ? rendered.length : totalSamples;
  for (let c = 0; c < 2; c++) {
    const data = rendered.getChannelData(c);
    for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(data[i]));
  }
  const scale = peak > 0.891 ? 0.891 / peak : 1; // -1 dBFS
  for (let c = 0; c < 2; c++) {
    const data = rendered.getChannelData(c);
    for (let i = 0; i < len; i++) data[i] *= scale;
  }
  const wav = audioBufferToWav(rendered, len);
  const blob = new Blob([wav], { type: 'audio/wav' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const keyName = document.getElementById('key').options[document.getElementById('key').selectedIndex].text;
  a.download = `MelodyLockNext-hook-${bpm}bpm-${keyName}${withTail ? '-withtail' : ''}.wav`;
  a.click();
  document.getElementById('status').textContent = `Exported ${len} samples. First transient at sample 0. Peak ≤ −1 dBFS.`;
}

function audioBufferToWav(buffer, length) {
  const numChannels = 2;
  const bytesPerSample = 3;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const view = new DataView(new ArrayBuffer(44 + dataSize));
  const writeString = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 24, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);
  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < numChannels; c++) {
      const s = Math.max(-1, Math.min(1, buffer.getChannelData(c)[i] || 0));
      const int = Math.floor(s * 0x7FFFFF);
      view.setUint8(offset, int & 0xFF);
      view.setUint8(offset + 1, (int >> 8) & 0xFF);
      view.setUint8(offset + 2, (int >> 16) & 0xFF);
      offset += 3;
    }
  }
  return view.buffer;
}

function exportMidi() {
  const bpm = state.bpm;
  const ticksPerBeat = 480;
  const stepTicks = ticksPerBeat / 4;
  const usPerBeat = Math.round(60000000 / bpm);
  // Meta track
  const meta = [
    0x00, 0xFF, 0x51, 0x03, (usPerBeat >> 16) & 0xFF, (usPerBeat >> 8) & 0xFF, usPerBeat & 0xFF,
    0x00, 0xFF, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08,
    0x00, 0xFF, 0x2F, 0x00
  ];
  // Chord track events
  const chordEvents = [];
  const melodyEvents = [];
  for (let s = 0; s < state.bars * 16; s++) {
    const chordIdx = Math.floor(s / 16) % 4;
    const chordStrs = state.chords.split(/\s+/).filter(Boolean);
    const baseNotes = parseChord(chordStrs[chordIdx] || 'C');
    const notes = transposeNotes(baseNotes, state.key);
    const tick = s * stepTicks;
    if (s % 16 === 0) {
      notes.forEach(n => {
        chordEvents.push({ tick, type: 'on', note: n, vel: 70 });
        chordEvents.push({ tick: tick + Math.round(stepTicks * 15), type: 'off', note: n, vel: 0 });
      });
    }
    // Melody events (simplified for recipes)
    if (state.recipe === 'arpeggio' && s % 4 === 0) {
      const m = notes[s % 3] + 12;
      melodyEvents.push({ tick, type: 'on', note: m, vel: 100 });
      melodyEvents.push({ tick: tick + Math.round(stepTicks * 0.9), type: 'off', note: m, vel: 0 });
    } else if (state.recipe === 'hook' && [0, 4, 8, 12].includes(s % 16)) {
      const m = notes[1] + 12;
      melodyEvents.push({ tick, type: 'on', note: m, vel: 110 });
      melodyEvents.push({ tick: tick + Math.round(stepTicks * 1.4), type: 'off', note: m, vel: 0 });
    }
  }
  function eventsToTrack(events) {
    events.sort((a, b) => a.tick - b.tick || (a.type === 'off' ? 1 : -1));
    const track = [];
    let last = 0;
    events.forEach(ev => {
      const d = Math.max(0, ev.tick - last);
      track.push(...varLen(d));
      track.push(ev.type === 'on' ? 0x90 : 0x80, ev.note & 0x7F, ev.vel & 0x7F);
      last = ev.tick;
    });
    track.push(0x00, 0xFF, 0x2F, 0x00);
    return track;
  }
  const chordTrack = eventsToTrack(chordEvents);
  const melodyTrack = eventsToTrack(melodyEvents);
  const tracks = [meta, chordTrack, melodyTrack];
  let file = [0x4D, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00, 0x06, 0x00, 0x01, 0x00, 0x03, 0x01, 0xE0]; // format 1, 3 tracks
  tracks.forEach(t => {
    file.push(0x4D, 0x54, 0x72, 0x6B, (t.length >> 24) & 0xFF, (t.length >> 16) & 0xFF, (t.length >> 8) & 0xFF, t.length & 0xFF);
    file = file.concat(t);
  });
  const blob = new Blob([new Uint8Array(file)], { type: 'audio/midi' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const keyName = document.getElementById('key').options[document.getElementById('key').selectedIndex].text;
  a.download = `MelodyLockNext-hook-${bpm}bpm-${keyName}.mid`;
  a.click();
}

function varLen(value) {
  const bytes = [];
  let v = value;
  bytes.unshift(v & 0x7F);
  while (v >>= 7) bytes.unshift((v & 0x7F) | 0x80);
  return bytes;
}

function persist() {
  localStorage.setItem('melodylocknext', JSON.stringify(state));
}

// UI bindings
document.getElementById('play').onclick = async () => {
  if (!Object.keys(buffers).length) {
    try { await loadSamples(); } catch (e) { document.getElementById('status').textContent = e.message; return; }
  }
  start();
};
document.getElementById('stop').onclick = stop;
document.getElementById('bpm').onchange = e => { state.bpm = Math.max(60, Math.min(180, parseInt(e.target.value) || 92)); persist(); };
document.getElementById('key').onchange = e => { state.key = parseInt(e.target.value); persist(); };
document.getElementById('chords').onchange = e => { state.chords = e.target.value; persist(); };
document.getElementById('bars').onchange = e => { state.bars = parseInt(e.target.value); persist(); };
document.getElementById('recipe').onchange = e => { state.recipe = e.target.value; persist(); };
document.getElementById('exportWav').onclick = () => exportWav(false);
document.getElementById('exportWavTail').onclick = () => exportWav(true);
document.getElementById('exportMid').onclick = exportMidi;

window.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });

// Restore
const saved = localStorage.getItem('melodylocknext');
if (saved) {
  try { Object.assign(state, JSON.parse(saved)); } catch (e) {}
}
document.getElementById('bpm').value = state.bpm;
document.getElementById('key').value = state.key;
document.getElementById('chords').value = state.chords;
document.getElementById('bars').value = state.bars;
document.getElementById('recipe').value = state.recipe;

document.body.addEventListener('click', () => {
  if (!ctx) {
    document.getElementById('progress').textContent = 'Initializing audio…';
    // preload on first interaction
  }
}, { once: true });
