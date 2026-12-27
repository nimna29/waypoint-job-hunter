/**
 * Every icon and logo in the project, made from the three files in brand/:
 *
 *   logo.png             the full logo, 2048 x 2048
 *   logo-with-name.png   the same with the name under it - dark backgrounds only
 *   icon-small.svg       the logo redrawn for 16 to 40 px, where the real one blurs
 *
 * `npm run icon` in desktop/. The results are kept in git, so this only needs
 * running after a file in brand/ changes. Uses the sharp that web/ already
 * installs (Next's image library), so the desktop needs no extra dependency.
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const at = (...p) => path.join(REPO, ...p);
const sharp = createRequire(at("web", "package.json"))("sharp");

/** The compass is centred here in both PNGs. */
const CENTRE = { x: 1024, y: 1022 };
/** Half-widths: the whole disc, and just inside it to the tips of the arrows. */
const DISC = 972;
const TIPS = 930;
/** The disc's own colour, so a tile behind it shows no edge. */
const NAVY = "#151c26";
const SMALL = [16, 20, 24, 32, 40];

const square = async (r) => {
  const { data, info } = await sharp(at("brand", "logo.png"))
    .extract({ left: CENTRE.x - r, top: CENTRE.y - r, width: r * 2, height: r * 2 })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return (size) => sharp(data, { raw: info }).resize(size, size);
};
const [disc, tips] = await Promise.all([square(DISC), square(TIPS)]);
const named = (size) =>
  sharp(at("brand", "logo-with-name.png")).extract({ left: 107, top: 115, width: 1832, height: 1832 }).resize(size, size);
const smallSvg = fs.readFileSync(at("brand", "icon-small.svg"));
const small = (size) => sharp(smallSvg, { density: 9 * size }).resize(size, size);

const png = (image) => image.png({ compressionLevel: 9 }).toBuffer();
const webp = (image) => image.webp({ quality: 90, alphaQuality: 100, effort: 6 }).toBuffer();

/** The logo on a solid tile: macOS and iOS want a filled square, not a circle. */
async function tile(size, { box = size, radius = 0, logo }) {
  const edge = (size - box) / 2;
  const back = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect x="${edge}" y="${edge}" width="${box}" height="${box}" rx="${radius}" fill="${NAVY}"/></svg>`;
  return sharp(Buffer.from(back)).composite([{ input: await png(tips(logo)) }]);
}

/** Pixel rows bottom-up in BGR(A), which is how both BMP and ICO store them. */
async function rows(image, channels) {
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  const stride = Math.ceil((info.width * channels) / 4) * 4;
  const out = Buffer.alloc(stride * info.height);
  for (let y = 0; y < info.height; y++)
    for (let x = 0; x < info.width; x++) {
      const from = (y * info.width + x) * info.channels;
      const to = (info.height - 1 - y) * stride + x * channels;
      out[to] = data[from + 2];
      out[to + 1] = data[from + 1];
      out[to + 2] = data[from];
      if (channels === 4) out[to + 3] = data[from + 3];
    }
  return out;
}

function dibHeader(width, height, bits, bytes) {
  const h = Buffer.alloc(40);
  h.writeUInt32LE(40, 0);
  h.writeInt32LE(width, 4);
  h.writeInt32LE(height, 8);
  h.writeUInt16LE(1, 12);
  h.writeUInt16LE(bits, 14);
  h.writeUInt32LE(bytes, 20);
  return h;
}

/** A Windows .ico: plain bitmaps, and a PNG for 256 - what every Windows tool reads. */
async function ico(sizes) {
  const frames = await Promise.all(
    sizes.map(async (size) => {
      const image = SMALL.includes(size) ? small(size) : disc(size);
      if (size === 256) return png(image);
      const pixels = await rows(image.ensureAlpha(), 4);
      // The old 1-bit mask still has to be there; the alpha channel is what counts.
      const mask = Buffer.alloc(Math.ceil(size / 32) * 4 * size);
      return Buffer.concat([dibHeader(size, size * 2, 32, pixels.length + mask.length), pixels, mask]);
    }),
  );
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(sizes.length, 4);
  let offset = head.length;
  frames.forEach((frame, i) => {
    const e = 6 + 16 * i;
    head[e] = head[e + 1] = sizes[i] % 256; // 256 is written as 0
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(frame.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += frame.length;
  });
  return Buffer.concat([head, ...frames]);
}

/** The picture down the side of the Windows installer's last page. */
async function sidebar() {
  const [width, height, logo] = [164, 314, 148];
  const image = sharp({ create: { width, height, channels: 3, background: "#0b0d10" } }).composite([
    { input: await png(named(logo)), left: (width - logo) / 2, top: 70 },
  ]);
  const pixels = await rows(image.removeAlpha(), 3);
  const head = Buffer.alloc(14);
  head.write("BM");
  head.writeUInt32LE(54 + pixels.length, 2);
  head.writeUInt32LE(54, 10);
  return Buffer.concat([head, dibHeader(width, height, 24, pixels.length), pixels]);
}

const files = {
  // The web app: the browser tab, a phone's home screen, and the logo on screen.
  "web/src/app/icon.svg": smallSvg,
  "web/src/app/favicon.ico": () => ico([16, 32, 48]),
  "web/src/app/apple-icon.png": async () => png(await tile(180, { logo: 164 })),
  "web/src/assets/logo.webp": () => webp(disc(256)),
  "web/src/assets/logo-with-name.webp": () => webp(named(560)),
  // The desktop app: Windows, macOS, Linux, the installer and the opening screen.
  "desktop/resources/icon.ico": () => ico([16, 20, 24, 32, 40, 48, 64, 128, 256]),
  "desktop/resources/icon-mac.png": async () => png(await tile(1024, { box: 824, radius: 185, logo: 776 })),
  "desktop/resources/icon.png": () => png(disc(512)),
  "desktop/resources/installerSidebar.bmp": sidebar,
  "desktop/src/logo-with-name.webp": () => webp(named(560)),
  // The top of the README.
  ".github/images/logo.webp": () => webp(disc(400)),
};

await Promise.all(
  Object.entries(files).map(async ([file, make]) => {
    const bytes = typeof make === "function" ? await make() : make;
    fs.mkdirSync(path.dirname(at(file)), { recursive: true });
    fs.writeFileSync(at(file), bytes);
    console.log(`${file.padEnd(42)} ${(bytes.length / 1024).toFixed(0).padStart(5)} KB`);
  }),
);
