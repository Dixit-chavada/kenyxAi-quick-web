/**
 * Whether the people of a meeting can be told from what is around them, from loudness alone. It only
 * decides about a hint on the screen: nothing of the recording is changed, cut or stopped by it.
 *
 * The loudest parts of the last seconds are the voices near the phone, the quietest are the surroundings.
 * Where the surroundings are loud and the voices hardly above them, the phone is too far away.
 */
const BIN_MS = 100;
/** Seconds looked at; a hint comes after this long at the earliest, and goes as slowly */
const WINDOW = 10_000 / BIN_MS;
/** Surroundings quieter than this do not disturb anybody (dB of full scale) */
const LOUD = -48;
/** Voices less than this above the surroundings are hard to follow; the hint goes at a little more */
const CLOSE_DB = 5;
const CLEAR_DB = 8;
/** Less change than this is a hum or hiss, also one lifted by automatic gain in a silent room */
const STEADY_DB = 1.5;

export class Surroundings {
  private bins: number[] = [];
  private sum = 0;
  private filled = 0;
  private since = 0;
  noisy = false;

  /** One block of samples: its loudness (rms) and length */
  push(rms: number, ms: number): boolean {
    this.sum += rms * rms * ms;
    this.filled += ms;
    if (this.filled < BIN_MS) return this.noisy;
    this.bins.push(10 * Math.log10(this.sum / this.filled + 1e-9));
    this.sum = this.filled = 0;
    if (this.bins.length > WINDOW) this.bins.shift();
    // Looked at once a second
    if (this.bins.length < WINDOW || ++this.since < 1000 / BIN_MS) return this.noisy;
    this.since = 0;
    const sorted = this.bins.slice().sort((a, b) => a - b);
    const around = sorted[Math.floor(WINDOW * 0.15)]!;
    const voices = sorted[Math.floor(WINDOW * 0.85)]!;
    const above = voices - around;
    this.noisy = around > LOUD && above > STEADY_DB && above < (this.noisy ? CLEAR_DB : CLOSE_DB);
    return this.noisy;
  }
}
