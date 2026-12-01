// Writes an FCPXML 1.9 timeline of the recorded takes, for DaVinci Resolve (File > Import > Timeline) or
// Final Cut Pro: every take in order on one track, with its sound, and a named marker at each cut.
//   node tools/make-resolve-timeline.mjs [--film film] [--plan tools/film-vande-bharat.json] [--name vande-bharat-60s]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const opt = (key, fallback) => { const i = args.indexOf(`--${key}`); return i === -1 ? fallback : args[i + 1]; };
const FILM = path.resolve(opt('film', 'film'));
const plan = JSON.parse(fs.readFileSync(path.resolve(opt('plan', 'tools/film-vande-bharat.json')), 'utf8'));
const NAME = opt('name', 'vande-bharat-60s');
const { fps: FPS, width: W, height: H } = plan;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const t = (frames) => `${frames}/${FPS}s`;
/** "03-viaduct" -> "Viaduct" */
export const title = (name) => name.replace(/^\d+-/, '').split('-').map((w, i) => (i ? w : w[0].toUpperCase() + w.slice(1))).join(' ')
  .replace(/\bdrivers\b/, "driver's");

function frames(file, fallback) {
  try {
    const out = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-count_packets', '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', file]).toString().trim();
    const n = parseInt(out, 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  } catch { return fallback; }
}

const takes = plan.segments.map((s) => {
  const file = path.join(FILM, 'segments', `${s.name}.mp4`);
  if (!fs.existsSync(file)) throw new Error(`missing ${file}: record the film first (sh tools/record-vande-bharat.sh)`);
  return { name: s.name, file, frames: frames(file, Math.round(s.seconds * FPS)) };
});
const total = takes.reduce((a, k) => a + k.frames, 0);

let resources = `    <format id="r1" name="FFVideoFormat${H}p${FPS}" frameDuration="1/${FPS}s" width="${W}" height="${H}" colorSpace="1-1-1 (Rec. 709)"/>\n`;
let spine = '';
let at = 0;
takes.forEach((k, i) => {
  const id = `r${i + 2}`;
  resources += `    <asset id="${id}" name="${esc(k.name)}" uid="${esc(k.name)}" start="0s" duration="${t(k.frames)}" hasVideo="1" format="r1" hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000" src="${esc(pathToFileURL(k.file).href)}"/>\n`;
  spine += `            <asset-clip ref="${id}" name="${esc(k.name)}" offset="${t(at)}" start="0s" duration="${t(k.frames)}" format="r1" tcFormat="NDF" audioRole="dialogue">\n`
    + `              <marker start="0s" duration="${t(1)}" value="${esc(`${String(i + 1).padStart(2, '0')}  ${title(k.name)}`)}"/>\n`
    + '            </asset-clip>\n';
  at += k.frames;
});

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.9">
  <resources>
${resources}  </resources>
  <library>
    <event name="Vande Bharat Express">
      <project name="Vande Bharat 60s">
        <sequence format="r1" duration="${t(total)}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k">
          <spine>
${spine}          </spine>
        </sequence>
      </project>
    </event>
  </library>
</fcpxml>
`;
const out = path.join(FILM, `${NAME}.fcpxml`);
fs.writeFileSync(out, xml);
console.log(`[timeline] ${takes.length} takes, ${(total / FPS).toFixed(2)} s -> ${out}`);
