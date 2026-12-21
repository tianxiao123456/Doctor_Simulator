// ========== 8-BIT DYNAMIC AUDIO & SFX ENGINE ==========
const CHIPTUNE_NOTE_FREQ = {
    R: 0,
    C2: 65.41, D2: 73.42, E2: 82.41, F2: 87.31, G2: 98.00, Ab2: 103.83, A2: 110.00, Bb2: 116.54, B2: 123.47,
    C3: 130.81, D3: 146.83, Eb3: 155.56, E3: 164.81, F3: 174.61, Fs3: 185.00, G3: 196.00, Ab3: 207.65, A3: 220.00, Bb3: 233.08, B3: 246.94,
    C4: 261.63, D4: 293.66, Eb4: 311.13, E4: 329.63, F4: 349.23, Fs4: 369.99, G4: 392.00, Ab4: 415.30, A4: 440.00, Bb4: 466.16, B4: 493.88,
    C5: 523.25, D5: 587.33, Eb5: 622.25, E5: 659.25, F5: 698.46, Fs5: 739.99, G5: 783.99, Ab5: 830.61, A5: 880.00, Bb5: 932.33, B5: 987.77,
    C6: 1046.50
};

// Four cohesive 8-bit scenes sharing C-major / A-minor harmonic DNA for seamless transitions.
// Each scene runs a 32-step (2-bar, 16th-note) loop across 4 classic chip channels:
// lead (square), arp (square), bass (triangle), and perc (8-bit noise/kick).
const CHIPTUNE_SCENES = {
    daily: {
        bpm: 112,
        filterHz: 2700,
        leadGain: 0.055,
        arpGain: 0.024,
        bassGain: 0.072,
        percGain: 0.022,
        lead: [
            'E5', 'R', 'G5', 'R', 'A5', 'R', 'G5', 'E5',
            'D5', 'R', 'E5', 'R', 'C5', 'R', 'R', 'R',
            'F5', 'R', 'E5', 'R', 'D5', 'R', 'C5', 'D5',
            'E5', 'R', 'D5', 'R', 'C5', 'R', 'R', 'R'
        ],
        arp: [
            'C4', 'E4', 'G4', 'E4', 'A3', 'C4', 'E4', 'C4',
            'D4', 'F4', 'A4', 'F4', 'C4', 'E4', 'G4', 'E4',
            'F3', 'A3', 'C4', 'A3', 'G3', 'B3', 'D4', 'B3',
            'C4', 'E4', 'G4', 'E4', 'G3', 'B3', 'D4', 'R'
        ],
        bass: [
            'C3', 'R', 'R', 'R', 'A2', 'R', 'R', 'R',
            'F2', 'R', 'R', 'R', 'C3', 'R', 'G2', 'R',
            'F2', 'R', 'R', 'R', 'G2', 'R', 'R', 'R',
            'C3', 'R', 'G2', 'R', 'C3', 'R', 'G2', 'R'
        ],
        perc: [
            'K', 'R', 'H', 'R', 'S', 'R', 'H', 'R',
            'K', 'R', 'H', 'R', 'S', 'R', 'H', 'R',
            'K', 'R', 'H', 'R', 'S', 'R', 'H', 'R',
            'K', 'R', 'H', 'K', 'S', 'R', 'H', 'R'
        ]
    },
    crowded: {
        bpm: 138,
        filterHz: 3100,
        leadGain: 0.058,
        arpGain: 0.030,
        bassGain: 0.078,
        percGain: 0.032,
        lead: [
            'G5', 'E5', 'G5', 'A5', 'G5', 'R', 'E5', 'G5',
            'A5', 'G5', 'E5', 'D5', 'E5', 'R', 'C5', 'R',
            'F5', 'D5', 'F5', 'G5', 'F5', 'E5', 'D5', 'C5',
            'D5', 'E5', 'G5', 'E5', 'D5', 'R', 'G4', 'R'
        ],
        arp: [
            'C4', 'G4', 'E4', 'G4', 'C4', 'G4', 'E4', 'G4',
            'A3', 'E4', 'C4', 'E4', 'A3', 'E4', 'C4', 'E4',
            'F3', 'C4', 'A3', 'C4', 'D3', 'A3', 'F3', 'A3',
            'G3', 'D4', 'B3', 'D4', 'G3', 'B3', 'D4', 'G4'
        ],
        bass: [
            'C3', 'R', 'C3', 'R', 'G2', 'R', 'C3', 'R',
            'A2', 'R', 'A2', 'R', 'E2', 'R', 'A2', 'R',
            'F2', 'R', 'F2', 'R', 'D2', 'R', 'F2', 'R',
            'G2', 'R', 'G2', 'A2', 'B2', 'R', 'G2', 'R'
        ],
        perc: [
            'K', 'H', 'H', 'K', 'S', 'H', 'K', 'H',
            'K', 'H', 'H', 'K', 'S', 'H', 'H', 'K',
            'K', 'H', 'H', 'K', 'S', 'H', 'K', 'H',
            'K', 'H', 'S', 'H', 'S', 'K', 'S', 'H'
        ]
    },
    critical: {
        bpm: 152,
        filterHz: 3300,
        leadGain: 0.062,
        arpGain: 0.032,
        bassGain: 0.088,
        percGain: 0.038,
        lead: [
            'E5', 'R', 'F5', 'E5', 'D5', 'R', 'C5', 'B4',
            'A4', 'R', 'E5', 'R', 'A5', 'R', 'G5', 'F5',
            'E5', 'R', 'F5', 'E5', 'D5', 'C5', 'B4', 'C5',
            'D5', 'R', 'E5', 'R', 'B4', 'R', 'R', 'R'
        ],
        arp: [
            'A3', 'C4', 'E4', 'C4', 'A3', 'C4', 'E4', 'C4',
            'F3', 'A3', 'C4', 'A3', 'F3', 'A3', 'C4', 'A3',
            'D3', 'F3', 'A3', 'F3', 'E3', 'Ab3', 'B3', 'Ab3',
            'E3', 'Ab3', 'B3', 'E4', 'E3', 'Ab3', 'B3', 'E4'
        ],
        bass: [
            'A2', 'A2', 'R', 'A2', 'C3', 'R', 'A2', 'R',
            'F2', 'F2', 'R', 'F2', 'A2', 'R', 'F2', 'R',
            'D2', 'D2', 'R', 'D2', 'F2', 'R', 'D2', 'R',
            'E2', 'E2', 'R', 'E2', 'Ab2', 'R', 'B2', 'R'
        ],
        perc: [
            'K', 'H', 'K', 'H', 'S', 'H', 'K', 'H',
            'K', 'K', 'H', 'H', 'S', 'H', 'K', 'S',
            'K', 'H', 'K', 'H', 'S', 'H', 'K', 'H',
            'K', 'S', 'K', 'S', 'S', 'S', 'H', 'K'
        ]
    },
    error: {
        bpm: 124,
        filterHz: 2200,
        leadGain: 0.056,
        arpGain: 0.025,
        bassGain: 0.075,
        percGain: 0.026,
        lead: [
            'A4', 'R', 'Ab4', 'R', 'G4', 'R', 'Fs4', 'R',
            'F4', 'R', 'E4', 'R', 'D4', 'R', 'R', 'R',
            'C5', 'R', 'B4', 'R', 'A4', 'R', 'Ab4', 'R',
            'E4', 'R', 'F4', 'E4', 'D4', 'R', 'E4', 'R'
        ],
        arp: [
            'A3', 'C4', 'E4', 'C4', 'Ab3', 'B3', 'E4', 'B3',
            'G3', 'Bb3', 'D4', 'Bb3', 'F3', 'A3', 'D4', 'A3',
            'D3', 'F3', 'A3', 'F3', 'E3', 'Ab3', 'B3', 'Ab3',
            'A3', 'C4', 'E4', 'C4', 'E3', 'Ab3', 'B3', 'R'
        ],
        bass: [
            'A2', 'R', 'R', 'R', 'Ab2', 'R', 'R', 'R',
            'G2', 'R', 'R', 'R', 'F2', 'R', 'R', 'R',
            'D2', 'R', 'R', 'R', 'E2', 'R', 'R', 'R',
            'A2', 'R', 'E2', 'R', 'A2', 'R', 'E2', 'R'
        ],
        perc: [
            'K', 'R', 'H', 'R', 'S', 'R', 'R', 'H',
            'K', 'R', 'H', 'R', 'S', 'R', 'H', 'R',
            'K', 'R', 'H', 'R', 'S', 'R', 'R', 'H',
            'K', 'R', 'S', 'R', 'K', 'R', 'H', 'R'
        ]
    }
};

const LEGACY_MUSIC_VOLUME_PERCENT = {
    low: 40,
    medium: 70,
    high: 100
};

function normalizeVolumePercent(raw, fallback = 70) {
    if (typeof raw === 'string' && Object.prototype.hasOwnProperty.call(LEGACY_MUSIC_VOLUME_PERCENT, raw)) {
        return LEGACY_MUSIC_VOLUME_PERCENT[raw];
    }
    const num = Number(raw);
    if (!Number.isFinite(num)) return fallback;
    return Math.max(0, Math.min(100, Math.round(num)));
}

function syncNormalizedAudioSettings(settings) {
    if (!settings || typeof settings !== 'object') return settings;
    if (settings.sfxVolume === undefined || settings.sfxVolume === null) {
        settings.sfxVolume = settings.sfx === false ? 0 : 80;
    } else {
        settings.sfxVolume = normalizeVolumePercent(settings.sfxVolume, 80);
    }
    settings.sfx = settings.sfx !== false && settings.sfxVolume > 0;

    const legacyOrNumericMusic = normalizeVolumePercent(settings.musicVolume, 70);
    const fallbackLast = legacyOrNumericMusic > 0 ? legacyOrNumericMusic : 70;
    if (settings.lastMusicVolume === undefined || settings.lastMusicVolume === null) {
        settings.lastMusicVolume = fallbackLast;
    } else {
        const normalizedLast = normalizeVolumePercent(settings.lastMusicVolume, fallbackLast);
        settings.lastMusicVolume = normalizedLast > 0 ? normalizedLast : 70;
    }

    if (settings.music === false && (typeof settings.musicVolume === 'string' || settings.musicVolume === undefined)) {
        settings.musicVolume = 0;
    } else {
        settings.musicVolume = legacyOrNumericMusic;
    }
    if (settings.musicVolume > 0) {
        settings.lastMusicVolume = settings.musicVolume;
    }
    settings.music = settings.musicVolume > 0;
    return settings;
}

const MUSIC_VOLUME_MAP = {
    low: 0.45,
    medium: 0.78,
    high: 1.0
};

const audioEngine = {
    context: null,
    master: null,
    musicMasterGain: null,
    musicFilter: null,
    noiseBuffer: null,
    decks: [null, null],
    activeDeckIndex: 0,
    schedulerId: null,
    currentScene: 'daily',
    musicPlaying: false,
    errorUntilMs: 0,
    errorResetTimer: null,
    pausedByVisibility: false,

    ensure() {
        if (typeof window === 'undefined') return null;
        if (this.context) {
            if (this.context.state === 'suspended' && !this.pausedByVisibility) {
                this.context.resume().catch(() => {});
            }
            return this.context;
        }
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return null;
        this.context = new AudioContextClass();
        this.master = this.context.createGain();
        this.master.gain.value = 0.82 * (this.getMasterVolumePercent() / 100);
        this.master.connect(this.context.destination);

        // Warm 8-bit shared bus: lowpass filter -> musicMasterGain -> master
        this.musicFilter = this.context.createBiquadFilter();
        this.musicFilter.type = 'lowpass';
        this.musicFilter.Q.value = 0.7;
        this.musicFilter.frequency.value = 2400;

        this.musicMasterGain = this.context.createGain();
        this.musicMasterGain.gain.value = 0.0001;

        this.musicFilter.connect(this.musicMasterGain);
        this.musicMasterGain.connect(this.master);

        // Create shared 8-bit white noise buffer for snare/hi-hat
        const len = Math.floor(this.context.sampleRate * 0.25);
        const buf = this.context.createBuffer(1, len, this.context.sampleRate);
        const ch = buf.getChannelData(0);
        let hold = 0;
        for (let i = 0; i < len; i++) {
            // Stepped sample-and-hold noise gives authentic NES 8-bit LFSR crunch
            if (i % 4 === 0) hold = Math.random() * 2 - 1;
            ch[i] = hold;
        }
        this.noiseBuffer = buf;

        this.decks = [0, 1].map(() => {
            const gain = this.context.createGain();
            gain.gain.value = 0.0001;
            gain.connect(this.musicFilter);
            return {
                gain,
                scene: null,
                active: false,
                stepIndex: 0,
                nextStepTime: 0,
                stopAtTime: 0
            };
        });

        if (this.context.state === 'suspended' && !this.pausedByVisibility) {
            this.context.resume().catch(() => {});
        }
        return this.context;
    },

    getMasterVolumePercent() {
        if (!gameState || !gameState.settings || gameState.settings.masterVolume === undefined) return 100;
        return normalizeVolumePercent(gameState.settings.masterVolume, 100);
    },

    setMasterVolume(percent) {
        const pct = normalizeVolumePercent(percent, 100);
        gameState.settings.masterVolume = pct;
        if (this.context && this.master) {
            const now = this.context.currentTime;
            try {
                this.master.gain.cancelScheduledValues(now);
                this.master.gain.setTargetAtTime(0.82 * (pct / 100), now, 0.04);
            } catch (_) {
                this.master.gain.value = 0.82 * (pct / 100);
            }
        }
    },

    getSfxVolumePercent() {
        if (!gameState || !gameState.settings) return 80;
        if (gameState.settings.sfxVolume !== undefined) {
            return normalizeVolumePercent(gameState.settings.sfxVolume, 80);
        }
        return gameState.settings.sfx === false ? 0 : 80;
    },

    getSfxScale() {
        const pct = this.getSfxVolumePercent();
        if (pct <= 0 || !gameState.settings.sfx) return 0;
        return Math.pow(pct / 100, 1.35) * 1.28;
    },

    tone(frequency, duration = 0.04, volume = 0.045, type = 'sine') {
        const scale = this.getSfxScale();
        if (scale <= 0) return;
        const context = this.ensure();
        if (!context) return;
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const now = context.currentTime;
        const scaledVolume = Math.max(0.0002, Math.min(0.45, volume * scale));
        oscillator.type = type;
        oscillator.frequency.setValueAtTime(frequency, now);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(scaledVolume, now + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
        oscillator.connect(gain);
        gain.connect(this.master);
        oscillator.start(now);
        oscillator.stop(now + duration + 0.02);
    },

    button() {
        this.tone(520, 0.04, 0.035, 'triangle');
    },

    selectOption(isSelected) {
        if (this.getSfxScale() <= 0) return;
        if (isSelected) {
            this.tone(560, 0.045, 0.034, 'triangle');
            setTimeout(() => this.tone(790, 0.06, 0.03, 'triangle'), 42);
        } else {
            this.tone(420, 0.04, 0.024, 'triangle');
        }
    },

    playPositiveTick() {
        this.tone(988, 0.075, 0.035, 'triangle');
    },

    playStreakFanfare() {
        if (!this.getSfxScale() || !this.getMasterVolumePercent()) return;
        [523, 659, 784, 1047, 1319].forEach((hz, i) => {
            setTimeout(() => this.tone(hz, i === 4 ? 0.22 : 0.09, 0.022, 'square'), i * 78);
        });
    },

    playSfxPreview() {
        if (this.getSfxScale() <= 0) return;
        this.tone(620, 0.055, 0.045, 'triangle');
        setTimeout(() => this.tone(840, 0.07, 0.04, 'triangle'), 60);
    },

    setSfxVolume(percent) {
        const pct = normalizeVolumePercent(percent, 80);
        gameState.settings.sfxVolume = pct;
        gameState.settings.sfx = pct > 0;
    },

    notification(type) {
        if (type === 'return_urgent') {
            this.tone(360, 0.09, 0.06, 'sawtooth');
            setTimeout(() => this.tone(480, 0.11, 0.06, 'sawtooth'), 110);
            return;
        }
        const frequency = {
            admit: 660,
            change: 390,
            followup: 780,
            lab: 520,
            finish_diag: 700,
            surgery_sched: 600,
            surgery_ok: 820,
            surgery_warn: 370
        }[type] || 500;
        this.tone(frequency, (type === 'change' || type === 'surgery_warn') ? 0.09 : 0.06, 0.05, 'sine');
    },

    computeMusicScene(state = gameState, nowMs = Date.now()) {
        if (!state || state.screen !== 'game') return 'daily';
        if (this.errorUntilMs > nowMs) return 'error';
        const patients = Array.isArray(state.patients) ? state.patients : [];
        const activePatients = patients.filter(p => p && p.status === 'active');
        const hasUnstableCritical = activePatients.some(p => p.critical && !p.stabilized);
        if (hasUnstableCritical) return 'critical';

        const slotCap = Math.max(1, Number(state.slotCap) || (state.shiftType === 'night' ? 10 : 15));
        const occupancy = activePatients.length / slotCap;
        const hasWaiting = Array.isArray(state.waitingQueue) && state.waitingQueue.length > 0;
        if (occupancy >= 0.75 || hasWaiting) return 'crowded';

        return 'daily';
    },

    isModalOrTutorialOpen() {
        if (typeof document === 'undefined') return false;
        const modal = document.getElementById('modalContainer');
        if (modal && modal.childElementCount > 0) return true;
        if (typeof tutorialState !== 'undefined' && tutorialState.active && !tutorialState.suspendedForModal) {
            return true;
        }
        return false;
    },

    getMusicVolumePercent() {
        if (!gameState || !gameState.settings) return 70;
        const pct = normalizeVolumePercent(gameState.settings.musicVolume, 70);
        if (gameState.settings.music === false) return 0;
        return pct;
    },

    getVolumeScale() {
        const pct = this.getMusicVolumePercent();
        if (pct <= 0) return 0;
        return Math.pow(pct / 100, 1.15);
    },

    applyBusAtmosphere(rampSeconds = 0.4) {
        if (!this.context || !this.musicFilter || !this.musicMasterGain) return;
        const now = this.context.currentTime;
        const sceneDef = CHIPTUNE_SCENES[this.currentScene] || CHIPTUNE_SCENES.daily;
        const inGame = gameState.screen === 'game';
        const ducked = inGame && this.isModalOrTutorialOpen();
        const volScale = this.getVolumeScale();

        let targetFreq = sceneDef.filterHz;
        let targetGain = 0.85 * volScale;
        if (!inGame) {
            targetFreq = 980;
            targetGain = 0.56 * volScale;
        } else if (ducked) {
            targetFreq = 1550;
            targetGain = 0.63 * volScale;
        }
        if (!this.musicPlaying || !gameState.settings.music || this.pausedByVisibility) {
            targetGain = 0.0001;
        }

        const dur = Math.max(0.05, rampSeconds);
        try {
            this.musicFilter.frequency.cancelScheduledValues(now);
            this.musicFilter.frequency.setTargetAtTime(targetFreq, now, dur * 0.35);
            this.musicMasterGain.gain.cancelScheduledValues(now);
            this.musicMasterGain.gain.setTargetAtTime(Math.max(0.0001, targetGain), now, dur * 0.35);
        } catch (_) {
            this.musicFilter.frequency.value = targetFreq;
            this.musicMasterGain.gain.value = Math.max(0.0001, targetGain);
        }
    },

    playTransitionStinger(kind, startTime) {
        if (!this.context || !this.musicFilter || !this.musicPlaying || !gameState.settings.music) return;
        const notes = kind === 'error'
            ? [
                { freq: CHIPTUNE_NOTE_FREQ.E5, offset: 0.00, dur: 0.075, type: 'square', vol: 0.068 },
                { freq: CHIPTUNE_NOTE_FREQ.Eb5, offset: 0.08, dur: 0.075, type: 'square', vol: 0.065 },
                { freq: CHIPTUNE_NOTE_FREQ.C5, offset: 0.16, dur: 0.12, type: 'square', vol: 0.07 }
            ]
            : kind === 'critical'
                ? [
                    { freq: CHIPTUNE_NOTE_FREQ.A4, offset: 0.00, dur: 0.07, type: 'square', vol: 0.062 },
                    { freq: CHIPTUNE_NOTE_FREQ.E5, offset: 0.085, dur: 0.07, type: 'square', vol: 0.068 },
                    { freq: CHIPTUNE_NOTE_FREQ.A5, offset: 0.17, dur: 0.11, type: 'square', vol: 0.072 }
                ]
                : [];
        notes.forEach(n => {
            const osc = this.context.createOscillator();
            const g = this.context.createGain();
            const t0 = Math.max(this.context.currentTime + 0.005, startTime + n.offset);
            osc.type = n.type;
            osc.frequency.setValueAtTime(n.freq, t0);
            g.gain.setValueAtTime(0.0001, t0);
            g.gain.linearRampToValueAtTime(n.vol, t0 + 0.008);
            g.gain.exponentialRampToValueAtTime(0.0001, t0 + n.dur);
            osc.connect(g);
            g.connect(this.musicFilter);
            osc.start(t0);
            osc.stop(t0 + n.dur + 0.02);
        });
    },

    scheduleChipVoice(deckGain, freq, time, duration, volume, waveType) {
        if (!freq || !this.context || !deckGain) return;
        const osc = this.context.createOscillator();
        const env = this.context.createGain();
        osc.type = waveType;
        osc.frequency.setValueAtTime(freq, time);
        const attack = 0.007;
        const sustainEnd = Math.max(time + attack + 0.015, time + duration * 0.82);
        const stopTime = time + duration + 0.018;
        env.gain.setValueAtTime(0.0001, time);
        env.gain.linearRampToValueAtTime(volume, time + attack);
        env.gain.setValueAtTime(volume * 0.78, sustainEnd);
        env.gain.exponentialRampToValueAtTime(0.0001, stopTime);
        osc.connect(env);
        env.connect(deckGain);
        osc.start(time);
        osc.stop(stopTime + 0.01);
    },

    scheduleChipPerc(deckGain, kind, time, volume) {
        if (!kind || kind === 'R' || !this.context || !deckGain) return;
        if (kind === 'K') {
            // 8-bit triangle pitch-drop kick
            const osc = this.context.createOscillator();
            const env = this.context.createGain();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(140, time);
            osc.frequency.exponentialRampToValueAtTime(44, time + 0.075);
            env.gain.setValueAtTime(0.0001, time);
            env.gain.linearRampToValueAtTime(volume * 2.1, time + 0.005);
            env.gain.exponentialRampToValueAtTime(0.0001, time + 0.085);
            osc.connect(env);
            env.connect(deckGain);
            osc.start(time);
            osc.stop(time + 0.095);
        } else if (this.noiseBuffer) {
            // 8-bit LFSR noise snare / hi-hat
            const src = this.context.createBufferSource();
            src.buffer = this.noiseBuffer;
            const filt = this.context.createBiquadFilter();
            filt.type = kind === 'S' ? 'bandpass' : 'highpass';
            filt.frequency.value = kind === 'S' ? 1400 : 4200;
            const env = this.context.createGain();
            const dur = kind === 'S' ? 0.085 : 0.032;
            env.gain.setValueAtTime(0.0001, time);
            env.gain.linearRampToValueAtTime(kind === 'S' ? volume * 1.1 : volume * 0.65, time + 0.003);
            env.gain.exponentialRampToValueAtTime(0.0001, time + dur);
            src.connect(filt);
            filt.connect(env);
            env.connect(deckGain);
            src.start(time);
            src.stop(time + dur + 0.01);
        }
    },

    scheduleDeckStep(deck, time) {
        const sceneDef = CHIPTUNE_SCENES[deck.scene];
        if (!sceneDef) return;
        const stepSec = 60 / sceneDef.bpm / 4; // 16th-note step
        const idx = deck.stepIndex % 32;

        const leadNote = sceneDef.lead[idx];
        if (leadNote && leadNote !== 'R') {
            this.scheduleChipVoice(deck.gain, CHIPTUNE_NOTE_FREQ[leadNote], time, stepSec * 1.55, sceneDef.leadGain, 'square');
        }
        const arpNote = sceneDef.arp[idx];
        if (arpNote && arpNote !== 'R') {
            this.scheduleChipVoice(deck.gain, CHIPTUNE_NOTE_FREQ[arpNote], time, stepSec * 0.88, sceneDef.arpGain, 'square');
        }
        const bassNote = sceneDef.bass[idx];
        if (bassNote && bassNote !== 'R') {
            this.scheduleChipVoice(deck.gain, CHIPTUNE_NOTE_FREQ[bassNote], time, stepSec * 1.85, sceneDef.bassGain, 'triangle');
        }
        const percHit = sceneDef.perc[idx];
        if (percHit && percHit !== 'R') {
            this.scheduleChipPerc(deck.gain, percHit, time, sceneDef.percGain);
        }

        deck.stepIndex = (idx + 1) % 32;
        deck.nextStepTime += stepSec;
    },

    tickScheduler() {
        if (!this.context || !this.musicPlaying || this.pausedByVisibility) return;
        if (this.context.state !== 'running') return;
        const now = this.context.currentTime;
        const lookaheadEnd = now + 0.13;

        this.decks.forEach(deck => {
            if (!deck || !deck.active) return;
            if (deck.stopAtTime > 0 && now >= deck.stopAtTime) {
                deck.active = false;
                deck.stopAtTime = 0;
                return;
            }
            if (deck.nextStepTime < now - 0.15) {
                deck.nextStepTime = now + 0.02;
            }
            while (deck.nextStepTime < lookaheadEnd) {
                if (deck.stopAtTime > 0 && deck.nextStepTime >= deck.stopAtTime) {
                    break;
                }
                this.scheduleDeckStep(deck, deck.nextStepTime);
            }
        });
    },

    crossfadeToScene(targetScene, options = {}) {
        const validScene = CHIPTUNE_SCENES[targetScene] ? targetScene : 'daily';
        const prevScene = this.currentScene;
        this.currentScene = validScene;

        if (!this.musicPlaying || !gameState.settings.music) return;
        const context = this.ensure();
        if (!context || !this.decks[0] || !this.decks[1]) return;

        const currentDeck = this.decks[this.activeDeckIndex];
        if (currentDeck.active && currentDeck.scene === validScene && !options.force) {
            this.applyBusAtmosphere(0.45);
            return;
        }

        const nextIndex = 1 - this.activeDeckIndex;
        const nextDeck = this.decks[nextIndex];
        const now = context.currentTime;
        const isError = validScene === 'error';
        const fadeSec = isError ? 0.25 : 0.95;

        // Beat-align transition to the nearest upcoming beat/half-beat on the active deck (<= 0.24s)
        let startAt = now + 0.02;
        if (!isError && currentDeck.active && currentDeck.nextStepTime > now) {
            const delta = currentDeck.nextStepTime - now;
            if (delta <= 0.24) {
                startAt = currentDeck.nextStepTime;
            }
        }

        // Prepare incoming deck aligned on a clean phrase boundary (step 0 or aligned beat)
        nextDeck.scene = validScene;
        nextDeck.active = true;
        nextDeck.stopAtTime = 0;
        nextDeck.stepIndex = isError ? 0 : (currentDeck.active ? (currentDeck.stepIndex - (currentDeck.stepIndex % 4)) % 32 : 0);
        nextDeck.nextStepTime = startAt;

        try {
            nextDeck.gain.gain.cancelScheduledValues(now);
            nextDeck.gain.gain.setValueAtTime(0.0001, now);
            nextDeck.gain.gain.setValueAtTime(0.0001, startAt);
            nextDeck.gain.gain.exponentialRampToValueAtTime(1.0, startAt + fadeSec);
        } catch (_) {
            nextDeck.gain.gain.value = 1.0;
        }

        if (currentDeck.active) {
            currentDeck.stopAtTime = startAt + fadeSec + 0.06;
            try {
                const curVal = Math.max(0.0001, currentDeck.gain.gain.value || 1.0);
                currentDeck.gain.gain.cancelScheduledValues(now);
                currentDeck.gain.gain.setValueAtTime(curVal, now);
                currentDeck.gain.gain.setValueAtTime(curVal, startAt);
                currentDeck.gain.gain.exponentialRampToValueAtTime(0.0001, startAt + fadeSec);
            } catch (_) {
                currentDeck.gain.gain.value = 0.0001;
            }
        }

        this.activeDeckIndex = nextIndex;
        this.applyBusAtmosphere(fadeSec);

        if (options.stinger) {
            this.playTransitionStinger(options.stinger, startAt);
        } else if (validScene === 'critical' && prevScene !== 'critical' && prevScene !== 'error') {
            this.playTransitionStinger('critical', startAt);
        }
    },

    syncMusicState() {
        const desiredScene = this.computeMusicScene(gameState);
        if (!gameState.settings || !gameState.settings.music) {
            this.currentScene = desiredScene;
            return desiredScene;
        }
        if (this.musicPlaying) {
            if (desiredScene !== this.currentScene) {
                this.crossfadeToScene(desiredScene);
            } else {
                this.applyBusAtmosphere(0.32);
            }
        } else {
            this.currentScene = desiredScene;
        }
        return desiredScene;
    },

    triggerErrorMusic(durationMs = 12000) {
        const nowMs = Date.now();
        this.errorUntilMs = nowMs + Math.max(4000, Number(durationMs) || 12000);
        if (this.errorResetTimer) {
            clearTimeout(this.errorResetTimer);
            this.errorResetTimer = null;
        }
        this.errorResetTimer = setTimeout(() => {
            this.errorResetTimer = null;
            if (Date.now() >= this.errorUntilMs - 50) {
                this.errorUntilMs = 0;
                this.syncMusicState();
            }
        }, Math.max(4000, Number(durationMs) || 12000) + 40);

        if (gameState.screen === 'game') {
            if (this.musicPlaying && gameState.settings && gameState.settings.music) {
                this.crossfadeToScene('error', { stinger: 'error', force: this.currentScene !== 'error' });
            } else {
                this.currentScene = 'error';
            }
        }
    },

    clearErrorMusic() {
        this.errorUntilMs = 0;
        if (this.errorResetTimer) {
            clearTimeout(this.errorResetTimer);
            this.errorResetTimer = null;
        }
    },

    startMusic() {
        if (!gameState.settings || !gameState.settings.music) return;
        const context = this.ensure();
        const targetScene = this.computeMusicScene(gameState);
        this.currentScene = targetScene;
        if (!context) return;

        if (this.musicPlaying) {
            this.syncMusicState();
            return;
        }

        this.musicPlaying = true;
        this.pausedByVisibility = false;
        const deck = this.decks[this.activeDeckIndex];
        const now = context.currentTime;
        deck.scene = targetScene;
        deck.active = true;
        deck.stepIndex = 0;
        deck.stopAtTime = 0;
        deck.nextStepTime = now + 0.04;
        try {
            deck.gain.gain.cancelScheduledValues(now);
            deck.gain.gain.setValueAtTime(0.0001, now);
            deck.gain.gain.exponentialRampToValueAtTime(1.0, now + 0.45);
        } catch (_) {
            deck.gain.gain.value = 1.0;
        }
        this.applyBusAtmosphere(0.45);

        if (!this.schedulerId && typeof setInterval === 'function') {
            this.schedulerId = setInterval(() => this.tickScheduler(), 45);
        }
    },

    stopMusic() {
        this.musicPlaying = false;
        if (this.schedulerId) {
            clearInterval(this.schedulerId);
            this.schedulerId = null;
        }
        if (this.context && this.musicMasterGain) {
            const now = this.context.currentTime;
            try {
                this.musicMasterGain.gain.cancelScheduledValues(now);
                this.musicMasterGain.gain.setTargetAtTime(0.0001, now, 0.08);
            } catch (_) {
                this.musicMasterGain.gain.value = 0.0001;
            }
        }
        if (Array.isArray(this.decks)) {
            this.decks.forEach(deck => {
                if (!deck) return;
                deck.active = false;
                deck.stopAtTime = 0;
            });
        }
    },

    setMusicVolume(level) {
        const pct = normalizeVolumePercent(level, 70);
        gameState.settings.musicVolume = pct;
        gameState.settings.music = pct > 0;
        if (pct > 0) {
            gameState.settings.lastMusicVolume = pct;
            if (!this.musicPlaying) {
                this.startMusic();
            } else {
                this.applyBusAtmosphere(0.15);
            }
        } else {
            this.stopMusic();
        }
    },

    toggleMusicMute() {
        const current = this.getMusicVolumePercent();
        if (current > 0) {
            gameState.settings.lastMusicVolume = current;
            this.setMusicVolume(0);
            return false;
        }
        const restored = normalizeVolumePercent(gameState.settings.lastMusicVolume, 70);
        this.setMusicVolume(restored > 0 ? restored : 70);
        return true;
    },

    handleVisibilityChange() {
        if (typeof document === 'undefined' || !this.context) return;
        if (document.hidden) {
            if (this.musicPlaying) {
                this.pausedByVisibility = true;
                this.applyBusAtmosphere(0.18);
                setTimeout(() => {
                    if (this.pausedByVisibility && this.context && this.context.state === 'running') {
                        this.context.suspend().catch(() => {});
                    }
                }, 220);
            }
        } else if (this.pausedByVisibility) {
            this.pausedByVisibility = false;
            if (this.musicPlaying && gameState.settings && gameState.settings.music) {
                this.context.resume().then(() => {
                    const activeDeck = this.decks[this.activeDeckIndex];
                    if (activeDeck && activeDeck.active) {
                        activeDeck.nextStepTime = this.context.currentTime + 0.04;
                    }
                    this.applyBusAtmosphere(0.35);
                }).catch(() => {});
            }
        }
    }
};

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    const unlockMusicOnGesture = () => {
        if (!gameState.settings || !gameState.settings.music) return;
        if (audioEngine.context && audioEngine.context.state === 'suspended' && !audioEngine.pausedByVisibility) {
            audioEngine.context.resume().catch(() => {});
        }
        if (!audioEngine.musicPlaying) {
            audioEngine.startMusic();
        }
    };
    document.addEventListener('pointerdown', unlockMusicOnGesture, { passive: true });
    document.addEventListener('keydown', unlockMusicOnGesture, { passive: true });
    document.addEventListener('click', (event) => {
        const button = event.target && typeof event.target.closest === 'function'
            ? event.target.closest('button')
            : null;
        if (!button || button.disabled) return;
        audioEngine.button();
        if (gameState.settings && gameState.settings.music && !audioEngine.musicPlaying) {
            audioEngine.startMusic();
        }
    });
    document.addEventListener('visibilitychange', () => {
        audioEngine.handleVisibilityChange();
    });
}

// ========== NOTIFICATION SYSTEM ==========
