/**
 * The start-up header: Ilse's leaf and dot, her name, version and what she does.
 * The leaf is what's cut out of the symbol (`.github/assets/symbol-ilse.svg`), painted, like the
 * site's favicon: 6 units tall, so the real image fits the text's 3 lines. Terminals that don't
 * show images get the same grid, one line per row.
 */
import chalk from 'chalk';

/** The leaf and the dot, on the symbol's own grid (one unit = 254/11): # = painted */
export const LEAF = [
  '     ###',
  '########',
  '####### ',
  '#   ### ',
  '  ####  ',
  ' ####  #',
];

/** The same grid as a PNG (320×240, transparent around), for terminals that show images */
export const LEAF_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAUAAAADwAQMAAABL4y8oAAAABlBMVEUAAAD6aQCpC58nAAAAAnRSTlMA/1uRIrUAAABVSURBVHja7dgxDgAgCANA/v9pnE1E0cTtunJ7UyKq5JwAQRAEwQeYzYAgCILgJ7gsKBAEQRBsw844AkEQBMEHWJ7r/xsIgiAI3sG9OcwkEARBECzhAPKxITGLV0CkAAAAAElFTkSuQmCC';

export const ORANGE = '#FA6900';
const MARGIN = '  ';
const GAP = '   ';
const WIDTH = LEAF[0].length * 2;
const IMAGE_ROWS = 3;
/** Columns kept for the image: 3 lines of it are 8 to 9 columns wide, by the terminal's line height */
const IMAGE_COLS = 9;

/**
 * One line per row, two columns per unit. Painted with the background: terminals leave a gap
 * between lines that block characters don't fill. Without colour there are only the blocks
 */
export function leafLines(color = chalk.level > 0): string[] {
  return LEAF.map(row => row.replace(/#+| +/g, run => {
    const cells = run.length * 2;
    if (run[0] !== '#') return ' '.repeat(cells);
    return color ? chalk.bgHex(ORANGE)(' '.repeat(cells)) : '█'.repeat(cells);
  }));
}

/** Terminals known to draw Kitty's image protocol. Never inside tmux/screen, which swallow it */
export function showsImages(env: NodeJS.ProcessEnv = process.env, tty = !!process.stdout.isTTY): boolean {
  if (!tty || env.TMUX || env.STY || env.NO_COLOR) return false;
  return env.TERM_PROGRAM === 'WarpTerminal' || env.TERM_PROGRAM === 'ghostty' || env.TERM === 'xterm-kitty';
}

/** Kitty's protocol: send and show a PNG (a=T, f=100), no reply (q=2), cursor where it was (C=1) */
function imageEscape(env: NodeJS.ProcessEnv): string {
  // Measured in Warp, with its default line height; the others work the columns out
  const size = env.TERM_PROGRAM === 'WarpTerminal' ? `c=${IMAGE_COLS},r=${IMAGE_ROWS}` : `r=${IMAGE_ROWS}`;
  return `\x1b_Ga=T,f=100,q=2,C=1,${size};${LEAF_PNG}\x1b\\`;
}

/** Text broken between words so no line passes `width` */
export function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  for (const word of text.split(' ')) {
    const last = out[out.length - 1];
    if (last !== undefined && last.length + 1 + word.length <= width) out[out.length - 1] = `${last} ${word}`;
    else out.push(word);
  }
  return out;
}

/** The header, ready to print: the text beside the leaf, or under it when the terminal is narrow */
export function banner(version: string, tagline: string, columns = process.stdout.columns || 80, env = process.env, image = showsImages(env)): string[] {
  const name = `${chalk.bold('Ilse')} ${chalk.dim(version)}`;
  const width = image ? IMAGE_COLS : WIDTH;
  const room = columns - MARGIN.length - width - GAP.length - 1;
  const narrow = room < 24;
  if (narrow) {
    const under = [name, ...wrap(tagline, Math.max(12, columns - MARGIN.length - 1))];
    const logo = columns > MARGIN.length + WIDTH ? [...leafLines(), ''] : [];
    return [...logo, ...under].map(l => MARGIN + l);
  }
  const side = [name, ...wrap(tagline, Math.min(room, 44))];
  const logo = image ? [] : leafLines();
  const height = image ? IMAGE_ROWS : logo.length;
  const rows = Math.max(height, side.length);
  const from = Math.floor((rows - side.length) / 2);
  const blank = ' '.repeat(width);
  if (!image) return Array.from({ length: rows }, (_, i) => MARGIN + (logo[i] ?? blank) + (side[i - from] ? GAP + side[i - from] : ''));
  // Room for the image first (at the bottom of the window it would scroll under the text), then
  // the image with the cursor put back, then each line of text to its right
  const open = `${'\n'.repeat(rows)}\x1b[${rows}A\x1b7${MARGIN}${imageEscape(env)}\x1b8`;
  const at = `\x1b[${MARGIN.length + width + GAP.length + 1}G`;
  return Array.from({ length: rows }, (_, i) => (i === 0 ? open : '') + (side[i - from] ? at + side[i - from] : ''));
}
