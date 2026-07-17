/**
 * core/TransportClock.ts — The single source of timing truth.
 *
 * The clock maps between two timelines:
 *   • HOST time — a monotonically increasing high-resolution clock in seconds.
 *     On the web this is AudioContext.currentTime (sample-accurate, immune to
 *     main-thread jank). In a JUCE port it becomes the audio device clock.
 *   • SONG time — seconds on the lesson timeline, affected by play/pause/seek
 *     and playback rate (slow-down practice, 0.5×..2×).
 *
 * requestAnimationFrame NEVER drives time — it only reads it for rendering.
 * Pure TS: the host time is injected as a function, so this file has zero
 * platform dependencies and ports to C++ unchanged.
 */
export class TransportClock {
  private readonly hostNow: () => number;

  private anchorHost = 0; // host time at last (re)start / rate change
  private anchorSong = 0; // song time at that same instant
  private _rate = 1;
  private _playing = false;

  constructor(hostNow: () => number) {
    this.hostNow = hostNow;
  }

  get playing() {
    return this._playing;
  }

  get rate() {
    return this._rate;
  }

  /** Current position on the song timeline, in seconds. */
  now(): number {
    if (!this._playing) return this.anchorSong;
    return this.anchorSong + (this.hostNow() - this.anchorHost) * this._rate;
  }

  /** Convert a song-time to the host clock (for scheduling metronome clicks). */
  songToHost(songTime: number): number {
    return this.anchorHost + (songTime - this.anchorSong) / this._rate;
  }

  /**
   * Convert a host-clock timestamp to song time. Used to score MIDI hits by
   * their driver-level timestamp instead of "whenever the callback ran".
   */
  hostToSong(hostTime: number): number {
    if (!this._playing) return this.anchorSong;
    return this.anchorSong + (hostTime - this.anchorHost) * this._rate;
  }

  start(fromSongTime?: number) {
    this.anchorSong = fromSongTime ?? this.now();
    this.anchorHost = this.hostNow();
    this._playing = true;
  }

  pause() {
    this.anchorSong = this.now();
    this._playing = false;
  }

  seek(songTime: number) {
    this.anchorSong = songTime;
    this.anchorHost = this.hostNow();
  }

  /** Change playback rate without a time jump (re-anchors at 'now'). */
  setRate(rate: number) {
    const t = this.now();
    this._rate = Math.min(2, Math.max(0.25, rate));
    this.anchorSong = t;
    this.anchorHost = this.hostNow();
  }
}
